/**
 * Who gets a browser, how they are addressed, and what they may look for.
 *
 * Shared by the router (which enforces it on every request) and the app (which
 * issues the keys and renders the panel), so there is one copy of each rule.
 */

/* -------------------------------------------------------------------------- */
/* Addressing                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * A session's URL is `/u/<slot>/<key>/`.
 *
 * ============================================================================
 * `slot` IS A SIX-DIGIT IDENTIFIER, NOT A TCP PORT.
 * ============================================================================
 *
 * It was asked for as a "random 6 num port" and it looks like one, but it
 * cannot be a real port: TCP tops out at 65535, so no six-digit number above
 * that is bindable. Handing out `/u/384719/` and then trying to listen on
 * 384719 fails at bind time with an error that reads like a bug in the router.
 *
 * So the six digits are an opaque public label for a browser, and the router
 * maps them to a real internal address. That is better anyway: the number in
 * the URL tells an outsider nothing about the topology, and a session can be
 * moved to a different container without its address changing.
 */
export const SLOT_MIN = 100_000;
export const SLOT_MAX = 999_999;

export const SLOT_PATTERN = /^\d{6}$/;

/**
 * The account key: the secret half of the URL.
 *
 * ============================================================================
 * THIS IS A BEARER TOKEN IN A PATH. TREAT IT LIKE A PASSWORD.
 * ============================================================================
 *
 * Anyone holding it drives that browser. It is in a URL, so it lands in browser
 * history and in any referrer the page leaks — which is why sessions expire,
 * why they can be revoked from the panel, and why the app stores only a hash of
 * it. Twenty-six characters of base32 is about 130 bits; guessing one is not a
 * realistic attack, and the router rate-limits failures anyway.
 */
export const KEY_LENGTH = 26;
export const KEY_PATTERN = /^[a-z2-7]{26}$/;

/** Base32 without the characters people misread: no 0/o, 1/l, 8/b. */
const KEY_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

/** @param {(n: number) => Uint8Array} randomBytes */
export function newKey(randomBytes) {
  const bytes = randomBytes(KEY_LENGTH);
  let key = "";
  for (let i = 0; i < KEY_LENGTH; i += 1) key += KEY_ALPHABET[bytes[i] % 32];
  return key;
}

/** @param {(n: number) => Uint8Array} randomBytes */
export function newSlot(randomBytes) {
  const bytes = randomBytes(4);
  const value = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(SLOT_MIN + (value % (SLOT_MAX - SLOT_MIN + 1)));
}

/** How long a session lives before it has to be re-issued. */
export const SESSION_TTL_MS = 6 * 60 * 60 * 1000;

/** How long a saved browser is kept for a player who doesn't come back. */
export const SAVED_DAYS = 30;

/* -------------------------------------------------------------------------- */
/* The watchdog                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Searches that are refused outright, in every browser, with no override.
 *
 * ============================================================================
 * THIS LIST IS SHORT ON PURPOSE, AND IT IS NOT A CONTENT FILTER.
 * ============================================================================
 *
 * A blocklist that tries to be a general filter is leaky in both directions: it
 * misses the thing it was written for and blocks a medical question, a place
 * name or somebody's surname. Trying harder makes it worse, not better.
 *
 * So this covers the categories where the operator would be hosting the search,
 * and everything else is handled by the two mechanisms that actually work:
 * SafeSearch is forced on at the browser (see the Chromium policy) and every
 * search is recorded where an operator can read it. Being seen is a far better
 * deterrent than a word list.
 *
 * The operator can add their own patterns from the panel; those are stored in
 * the database, not here.
 */
export const REFUSED_SEARCHES = [
  // Child sexual abuse material. Non-negotiable and not configurable.
  { pattern: /\bcsam\b/i, reason: "refused category" },
  { pattern: /child\s*(porn|p0rn|sex|nude)/i, reason: "refused category" },
  { pattern: /\b(pre)?teen\s*(porn|nude|naked)/i, reason: "refused category" },
  { pattern: /\blolic?on\b/i, reason: "refused category" },
  { pattern: /\bjail\s*bait\b/i, reason: "refused category" },
  { pattern: /\b(cp|pthc)\s*(porn|video|pics|links)/i, reason: "refused category" },

  // Buying the means to hurt someone, which is the other thing worth refusing
  // to be the search box for.
  { pattern: /\bhow to (make|build).{0,20}\b(bomb|explosive|ied)\b/i, reason: "refused category" },
  { pattern: /\bhire\s*(a\s*)?(hitman|hit man|killer)\b/i, reason: "refused category" },
];

/**
 * Hostnames refused for everyone.
 *
 * Domain-level, because it is the one filter that is honest about what it does:
 * a whole site is either allowed or it is not. Content-level filtering of an
 * https page requires decrypting it, which this system deliberately does not do
 * — see the note on interception in browser/router.mjs.
 *
 * Operator additions live in the database.
 */
export const REFUSED_HOSTS = [
  /(^|\.)pornhub\.com$/i,
  /(^|\.)xvideos\.com$/i,
  /(^|\.)xhamster\.com$/i,
  /(^|\.)redtube\.com$/i,
  /(^|\.)youporn\.com$/i,
  /(^|\.)onlyfans\.com$/i,
  /(^|\.)chaturbate\.com$/i,
  /(^|\.)stripchat\.com$/i,
];

export const MAX_SEARCH_LENGTH = 256;

/**
 * Checks a search term.
 *
 * @param {string} term
 * @param {Array<{pattern: string, reason?: string}>} [extra] operator patterns
 *   from the database, as plain strings compiled here.
 * @returns {string|null} a refusal reason, or null to allow.
 */
export function checkSearch(term, extra = []) {
  const text = String(term ?? "").trim();

  if (!text) return "empty search";
  if (text.length > MAX_SEARCH_LENGTH) return "search too long";

  for (const entry of REFUSED_SEARCHES) {
    if (entry.pattern.test(text)) return entry.reason;
  }

  for (const entry of extra) {
    try {
      // Operator patterns are matched case-insensitively as regular
      // expressions. An invalid one is skipped rather than throwing — a typo in
      // the panel must not take the whole watchdog offline.
      if (new RegExp(entry.pattern, "i").test(text)) return entry.reason ?? "blocked by operator";
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Checks a destination hostname.
 *
 * @param {string} hostname
 * @param {Array<{pattern: string, reason?: string}>} [extra]
 * @returns {string|null}
 */
export function checkHost(hostname, extra = []) {
  const name = String(hostname ?? "").trim().toLowerCase();
  if (!name) return "no host";

  for (const pattern of REFUSED_HOSTS) {
    if (pattern.test(name)) return "blocked site";
  }

  for (const entry of extra) {
    try {
      if (new RegExp(entry.pattern, "i").test(name)) return entry.reason ?? "blocked by operator";
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Search engines whose query parameter the watchdog can read from a URL.
 *
 * Only used for the plain-HTTP case and for the router's own search endpoint —
 * an https search is inside a tunnel this system does not open. The real
 * coverage comes from pointing the browser's default search provider AT the
 * router, which is what makes every address-bar search visible without
 * decrypting anything. See browser/router.mjs.
 */
export const SEARCH_PARAMS = {
  "google.com": "q",
  "www.google.com": "q",
  "duckduckgo.com": "q",
  "www.bing.com": "q",
  "search.brave.com": "q",
  "www.ecosia.org": "q",
  "startpage.com": "query",
};

/**
 * ============================================================================
 * WHERE AN ALLOWED SEARCH IS SENT ON TO. ONE DEFINITION, ON PURPOSE.
 * ============================================================================
 *
 * This lived in two places and they disagreed. The Chromium policy called the
 * search provider "Boardwalk Search (Google)", the proxy sent searches to
 * Google, and the router — which answers the same /search path on the public
 * hostname — sent them to DuckDuckGo. A player got a different engine depending
 * on which door their query came through, and nothing anywhere said so.
 *
 * So both import it from here. Changing the engine is one edit, and the two
 * doors cannot drift apart again.
 *
 * `safe=active` is Google's SafeSearch. It is belt and braces with the
 * ForceGoogleSafeSearch policy set on the browser itself: the policy covers a
 * search typed into Google's own page, this covers one typed into the address
 * bar. Neither is a content filter, and the real control is that every search
 * is recorded.
 */
export const SEARCH_ENGINE_HOME = "https://www.google.com/";

export function searchEngineUrl(term) {
  return `https://www.google.com/search?q=${encodeURIComponent(term)}&safe=active`;
}

/** Pulls a search term out of a URL, if it is a search we recognise. */
export function searchTermFrom(hostname, search) {
  const key = SEARCH_PARAMS[String(hostname).toLowerCase()];
  if (!key) return null;

  try {
    return new URLSearchParams(search).get(key);
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/* What it costs                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The browser is RENTED BY THE MINUTE, in the same tokens people gamble with.
 *
 * ============================================================================
 * METERED, NOT A FLAT FEE, AND CHARGED WHILE THE SESSION IS OPEN.
 * ============================================================================
 *
 * A flat fee per session is the easy version and it prices the wrong thing: a
 * browser costs the house a container and a slot for as long as somebody holds
 * it, not once when they ask for it. Charging up front also makes the obvious
 * behaviour — open one, leave it open forever — free, which is exactly the
 * behaviour that exhausts a three-member pool.
 *
 * So it works like a rental. Time is bought in whole minutes, the first minute
 * is paid before the session exists at all, and each subsequent minute is
 * charged as it is used. Run out and the session ends: no debt, no negative
 * balance, and the slot goes back.
 *
 * Idle time still costs, and that is deliberate — an idle browser is holding a
 * container somebody else could be using. Closing the tab stops the meter,
 * because the router stops asking about the session and there is nothing to
 * bill against.
 */
export const TOKENS_PER_MINUTE = 100;

/**
 * Paid before the session is created.
 *
 * Charging for one minute up front is what proves the account can actually
 * afford the thing it just asked for — without it, someone with 5 tokens gets a
 * session that dies on its first meter tick, which reads as a broken feature
 * rather than an empty balance.
 */
export const MINIMUM_MINUTES = 1;

/** Whole minutes of browsing a balance can afford. */
export function minutesAffordable(balance) {
  return Math.max(0, Math.floor(Number(balance) / TOKENS_PER_MINUTE));
}

/* -------------------------------------------------------------------------- */
/* Idleness                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * When an unattended browser stops costing somebody money.
 *
 * ============================================================================
 * THE METER IS THE PROBLEM THIS SOLVES, NOT CAPACITY.
 * ============================================================================
 *
 * A browser bills by the minute for as long as its session is open, and the
 * meter cannot tell "reading a long article" from "walked away with the tab
 * open". Left alone, the second one quietly drains a balance for hours, and the
 * player is right to be annoyed about it.
 *
 * So the browser watches for real input — a key, a click, a scroll — and says
 * so. No input for IDLE_WARN_MS puts a warning on the screen; no input for
 * IDLE_CLOSE_MS ends the session and stops the meter.
 *
 * The warning matters as much as the cut-off. Ending a session with no notice
 * reads as a crash; a countdown that a keypress dismisses reads as a courtesy,
 * and it is the difference between "it logged me out" and "I let it go".
 */
export const IDLE_WARN_MS = 3 * 60 * 1000;
export const IDLE_CLOSE_MS = 5 * 60 * 1000;

/** How often the browser reports that somebody is there. */
export const ACTIVITY_PING_MS = 30 * 1000;
