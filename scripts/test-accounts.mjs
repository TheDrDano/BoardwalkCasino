/**
 * Signing up, signing in, and Google: who gets into which account, and who doesn't.
 *
 * Google is played by a small server in this script. Start the API against a database you can
 * throw away first, and then run `npm run test:accounts`:
 *
 *   GOOGLE_CLIENT_ID=test-client GOOGLE_CLIENT_SECRET=test-secret \
 *   GOOGLE_TOKEN_ENDPOINT=http://localhost:8798/token npm run dev
 */
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";

import postgres from "postgres";

const API = "http://localhost:3030";
/** What the API thinks its public address is. Google has to send people back there. */
const SITE = (process.env.CASINO_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
const DOMAIN = "test.example";

const sql = postgres(process.env.DATABASE_URL ?? "postgres://casino:casino@localhost:5434/casino");

/** What the next sign-in claims to be. */
let answer = null;
const google = createServer((request, response) => {
  let body = "";
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    const form = new URLSearchParams(body);
    const proof = createHash("sha256").update(form.get("code_verifier")).digest("base64url");
    const right =
      proof === answer.challenge &&
      form.get("client_secret") === "test-secret" &&
      form.get("redirect_uri") === `${SITE}/api/auth/google/callback`;
    response.writeHead(right ? 200 : 400, { "content-type": "application/json" });
    const claims = Buffer.from(JSON.stringify(answer.claims)).toString("base64url");
    response.end(JSON.stringify({ id_token: `x.${claims}.x` }));
  });
}).listen(8798);

class Browser {
  cookies = new Map();
  // Every visitor from an address of their own, so the limits only count where they're tested.
  ip = randomUUID();

  async go(path, options = {}) {
    const response = await fetch(API + path, {
      redirect: "manual",
      ...options,
      headers: {
        ...options.headers,
        "x-casino-client-ip": this.ip,
        cookie: [...this.cookies].map((pair) => pair.join("=")).join("; "),
      },
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = line.match(/^([^=]+)=([^;]*)/);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }

  async json(path, fields, method = fields ? "POST" : "GET") {
    const body = fields && Object.keys(fields).length > 0 ? new FormData() : undefined;
    for (const [name, value] of Object.entries(fields ?? {})) body.set(name, value);
    return (await this.go(path, { method, body })).json();
  }

  /** A whole Google sign-in. Returns the page it ends on. */
  async google(claims, change = (query) => query) {
    const start = await this.go("/api/auth/google");
    const query = new URL(start.headers.get("location")).searchParams;
    assert.ok(query.get("code_challenge"), "sends people to Google");
    answer = {
      challenge: query.get("code_challenge"),
      claims: {
        iss: "https://accounts.google.com",
        aud: "test-client",
        exp: Date.now() / 1000 + 600,
        nonce: query.get("nonce"),
        email_verified: true,
        email: `${randomUUID()}@${DOMAIN}`,
        ...claims,
      },
    };
    const back = change({ code: "abc", state: query.get("state") });
    const end = await this.go(`/api/auth/google/callback?${new URLSearchParams(back)}`);
    return end.headers.get("location").replace(SITE, "");
  }
}

const clean = () => sql`delete from users where email like ${`%@${DOMAIN}`}`;

try {
  await clean();
  const sub = randomUUID();
  const email = `new@${DOMAIN}`;

  // --- a new player, with Google
  const player = new Browser();
  assert.equal(await player.google({ sub, email }), "/me?welcome=1");
  const { user } = await player.json("/api/me");
  assert.match(user.username, /^player_\d+$/, "no real name from the Google profile");
  assert.equal(user.balance, 5_000);
  assert.deepEqual([user.hasPassword, user.hasGoogle], [false, true]);

  const elsewhere = new Browser();
  assert.equal(await elsewhere.google({ sub, email: `changed@${DOMAIN}` }), "/");
  assert.equal((await elsewhere.json("/api/me")).user.username, user.username, "found by Google's id");

  // --- connecting and disconnecting
  assert.ok((await player.json("/api/auth/google", {}, "DELETE")).error, "would lock them out");
  assert.ok((await player.json("/api/account/password", { next: "password123" })).ok);
  assert.ok((await player.json("/api/auth/google", {}, "DELETE")).ok);
  assert.equal(await player.google({ sub, email }), "/me?google=connected");

  // --- an account with the same email is never handed over
  const victim = new Browser();
  await victim.json("/api/auth/signup", { username: "test_carl", password: "password123", email: `carl@${DOMAIN}` });
  const [{ code }] = await sql`select code from pending_signups where username = 'test_carl'`;
  const wrong = code === "000000" ? "111111" : "000000";
  assert.match((await victim.json("/api/auth/signup/confirm", { code: wrong })).error, /not the code/);
  assert.equal((await sql`select 1 from users where username = 'test_carl'`).length, 0);
  assert.equal((await victim.json("/api/auth/signup/confirm", { code })).next, "/");
  assert.equal((await victim.json("/api/session")).user.username, "test_carl");
  for (const taken of [`carl@${DOMAIN}`, `carl+x@${DOMAIN}`]) {
    assert.equal(
      await new Browser().google({ sub: randomUUID(), email: taken }),
      "/login?error=google_email_taken",
    );
  }
  assert.equal(await victim.google({ sub, email }), "/me?error=google_linked_elsewhere");

  // --- answers that aren't from Google, or aren't for this sign-in
  for (const claims of [
    { iss: "https://evil.example" },
    { aud: "someone-else" },
    { exp: 1 },
    { nonce: "old" },
    { email_verified: false },
    { sub: "" },
  ]) {
    const page = await new Browser().google({ sub: randomUUID(), ...claims });
    assert.equal(page, "/login?error=google_failed", JSON.stringify(claims));
  }
  const expired = "/login?error=google_expired";
  assert.equal(await new Browser().google({ sub }, (q) => ({ ...q, state: `${q.state}x` })), expired);
  assert.equal(
    await new Browser().google({ sub }, ({ state }) => ({ state, error: "access_denied" })),
    "/login?error=google_cancelled",
  );

  // --- bans, deleting, guessing
  await sql`update users set banned = true where google_sub = ${sub}`;
  assert.equal(await new Browser().google({ sub, email }), "/login?error=google_banned");
  await sql`update users set banned = false where google_sub = ${sub}`;
  const gone = await player.json("/api/account/delete", { confirm: user.username, password: "password123" });
  assert.equal(gone.ok, "deleted");
  assert.equal((await sql`select 1 from users where google_sub = ${sub}`).length, 0);

  const guesser = new Browser();
  const guess = (password) => guesser.json("/api/auth/login", { username: "test_carl", password });
  for (let i = 0; i < 10; i += 1) assert.match((await guess(`wrong ${i}`)).error, /Wrong username/);
  assert.match((await guess("password123")).error, /Too many tries/);
  const owner = await new Browser().json("/api/auth/login", { username: "test_carl", password: "password123" });
  assert.equal(owner.next, "/", "someone else's guesses don't lock you out");

  console.log("accounts: all good");
} finally {
  await clean();
  await sql.end();
  google.close();
}
