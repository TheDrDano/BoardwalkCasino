import "server-only";

/**
 * Limits on what someone can try before they have an account.
 *
 * OSapi doesn't limit how often a route is called, so without this anyone could guess passwords
 * as fast as the server answers. Each guess also costs a bcrypt round, which makes a flood of
 * them slow the games down for everyone.
 *
 * Kept in memory: one container serves the API, and starting over after a deploy is fine.
 */

export class TooManyTries extends Error {
  constructor(readonly retryAfter: number) {
    super("too many tries");
    this.name = "TooManyTries";
  }
}

const windows = new Map<string, { count: number; resetAt: number }>();

function hit(key: string, limit: number, windowMs: number) {
  const now = Date.now();
  if (windows.size > 10_000) {
    for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
  }

  const current = windows.get(key);
  const window =
    current && current.resetAt > now ? current : { count: 0, resetAt: now + windowMs };
  window.count += 1;
  windows.set(key, window);

  if (window.count > limit) throw new TooManyTries(Math.ceil((window.resetAt - now) / 1000));
}

/**
 * The visitor's address, as the site's Worker saw it.
 *
 * Not X-Forwarded-For: between two domains Cloudflare replaces the visitor's address with one
 * shared by every Worker, and then the whole casino would be locked out after 20 sign-ins.
 * Only the Worker holds the key that gets a request this far, so a visitor can't set this.
 */
function clientIp(headers: Headers): string {
  // The operator panel isn't behind the Worker, and there Cloudflare's own header is right.
  return headers.get("x-casino-client-ip") ?? headers.get("cf-connecting-ip") ?? "unknown";
}

const MINUTE = 60_000;

const signInKeys = (headers: Headers, identifier: string) => {
  const ip = clientIp(headers);
  const who = identifier.trim().toLowerCase().slice(0, 254);
  return { ip: `signin:ip:${ip}`, pair: `signin:pair:${ip}:${who}`, who: `signin:who:${who}` };
};

/**
 * Three limits. The one per account counts every address together, so spreading guesses out
 * doesn't help. It's high enough that one address can't use it to lock someone else out.
 */
export function limitSignIn(headers: Headers, identifier: string) {
  const keys = signInKeys(headers, identifier);
  hit(keys.ip, 20, 5 * MINUTE);
  hit(keys.pair, 10, 10 * MINUTE);
  hit(keys.who, 60, 10 * MINUTE);
}

/** The password was right, so that try doesn't count. */
export function forgiveSignIn(headers: Headers, identifier: string) {
  const keys = signInKeys(headers, identifier);
  windows.delete(keys.pair);
  for (const key of [keys.ip, keys.who]) {
    const window = windows.get(key);
    if (window) window.count -= 1;
  }
}

/** Each of these sends an email, so it's tighter. */
export function limitSignUp(headers: Headers) {
  hit(`signup:${clientIp(headers)}`, 6, 15 * MINUTE);
}

/** Says no instead of throwing, because the browser is on its way to a page here. */
export function googleAllowed(headers: Headers): boolean {
  try {
    // Leaving for Google and coming back each count.
    hit(`google:${clientIp(headers)}`, 60, 5 * MINUTE);
    return true;
  } catch {
    return false;
  }
}

/** Password checks by someone who is signed in already, such as deleting the account. */
export function limitPasswordCheck(userId: string) {
  hit(`password:${userId}`, 8, 10 * MINUTE);
}
