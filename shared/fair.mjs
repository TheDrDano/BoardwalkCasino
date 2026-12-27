/**
 * Provably fair randomness.
 *
 * ============================================================================
 * WHY THIS EXISTS, AND WHY IT IS NOT `Math.random()`
 * ============================================================================
 *
 * BIG Studio pays out play chips, so nobody is losing money — but a casino
 * whose results cannot be checked teaches its players nothing, and the whole
 * appeal of the genre is the audit. This is the commit-reveal scheme the real
 * crypto casinos use, implemented properly:
 *
 *   1. The server generates a 32-byte `serverSeed` and shows the player only
 *      `sha256(serverSeed)` BEFORE any bet is placed. That hash is the
 *      commitment: the server can no longer change the seed without the hash
 *      changing, and it cannot derive the seed from the hash either.
 *   2. The player supplies a `clientSeed` — any string, changeable at will.
 *      Because it mixes into every roll, the server cannot have precomputed a
 *      losing outcome for a seed it had not seen.
 *   3. A per-seed-pair `nonce` increments once per bet, so the same two seeds
 *      never produce the same roll twice.
 *   4. When the player rotates their seed pair, the server REVEALS the old
 *      `serverSeed`. Anyone can then re-run every past bet and confirm both
 *      that the hash matches and that each result follows from the inputs.
 *
 * The verifier at /fairness runs exactly this file in the browser, so what
 * checks the bet is the same code that produced it.
 *
 * ============================================================================
 * THIS FILE IS PLAIN .mjs ON PURPOSE — DO NOT CONVERT IT TO TypeScript
 * ============================================================================
 *
 * Two processes need it: the Next app (TypeScript, bundled) and the realtime
 * service (plain `node realtime/server.mjs`, no build step at all). A .ts file
 * would need compiling for the second, and the estate has already learned what
 * happens when one piece of logic exists as two copies that must be kept in
 * step by hand — see the two CREATE TABLE definitions in ShopSmallUS.
 *
 * Types come from JSDoc, so the TypeScript side still gets full checking.
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/* -------------------------------------------------------------------------- */
/* Seeds                                                                       */
/* -------------------------------------------------------------------------- */

/** @returns {string} A fresh 32-byte server seed, hex encoded. */
export function newServerSeed() {
  return randomBytes(32).toString("hex");
}

/**
 * The commitment shown to the player before they bet.
 * @param {string} serverSeed
 * @returns {string} hex sha256
 */
export function hashServerSeed(serverSeed) {
  return createHash("sha256").update(serverSeed).digest("hex");
}

/**
 * Confirms a revealed seed matches the hash the player was shown. Compared in
 * constant time — not because a timing attack on a play-money casino matters,
 * but because writing `===` here and copying it into somewhere that does is
 * exactly how that bug spreads.
 *
 * @param {string} serverSeed
 * @param {string} expectedHash
 * @returns {boolean}
 */
export function verifyServerSeed(serverSeed, expectedHash) {
  const actual = Buffer.from(hashServerSeed(serverSeed), "hex");
  let expected;
  try {
    expected = Buffer.from(expectedHash, "hex");
  } catch {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/** @returns {string} A default client seed for a player who has not set one. */
export function newClientSeed() {
  return randomBytes(8).toString("hex");
}

/* -------------------------------------------------------------------------- */
/* The byte stream                                                             */
/* -------------------------------------------------------------------------- */

/**
 * HMAC-SHA256 keyed by the server seed over `clientSeed:nonce:cursor`.
 *
 * The cursor is what lets one bet consume more than 32 bytes: a 52-card shuffle
 * needs far more entropy than a dice roll, so the stream simply continues into
 * the next HMAC block rather than truncating.
 *
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @param {number} cursor
 * @returns {Buffer} 32 bytes
 */
function block(serverSeed, clientSeed, nonce, cursor) {
  return createHmac("sha256", serverSeed).update(`${clientSeed}:${nonce}:${cursor}`).digest();
}

/**
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @param {number} count how many bytes to produce
 * @returns {number[]}
 */
export function bytes(serverSeed, clientSeed, nonce, count) {
  /** @type {number[]} */
  const out = [];
  let cursor = 0;
  while (out.length < count) {
    const buf = block(serverSeed, clientSeed, nonce, cursor);
    for (let i = 0; i < buf.length && out.length < count; i += 1) out.push(buf[i]);
    cursor += 1;
  }
  return out;
}

/**
 * Floats in [0, 1). Four bytes each, combined as a base-256 fraction — the
 * standard construction, and the one every third-party verifier expects.
 *
 * Using ONE byte per float (b / 256) would give only 256 distinct outcomes,
 * which is invisible on a coin flip and glaring on a crash multiplier.
 *
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @param {number} count
 * @returns {number[]}
 */
export function floats(serverSeed, clientSeed, nonce, count) {
  const raw = bytes(serverSeed, clientSeed, nonce, count * 4);
  /** @type {number[]} */
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const o = i * 4;
    out.push(
      raw[o] / 256 + raw[o + 1] / 256 ** 2 + raw[o + 2] / 256 ** 3 + raw[o + 3] / 256 ** 4,
    );
  }
  return out;
}

/**
 * Integers in [0, max) — `max` exclusive.
 *
 * Straight multiplication rather than modulo. `float * max` inherits the
 * uniformity of the float; `byte % max` does not, and biases low values
 * whenever 256 is not a multiple of max (37 pockets on a roulette wheel, 40
 * keno numbers, 52 cards — all of them).
 *
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @param {number} count
 * @param {number} max
 * @returns {number[]}
 */
export function ints(serverSeed, clientSeed, nonce, count, max) {
  return floats(serverSeed, clientSeed, nonce, count).map((f) => Math.floor(f * max));
}

/* -------------------------------------------------------------------------- */
/* Derived draws                                                               */
/* -------------------------------------------------------------------------- */

/**
 * A deterministic Fisher-Yates shuffle of 0..n-1.
 *
 * DRAWING CARDS ONE AT A TIME AND REJECTING DUPLICATES IS NOT EQUIVALENT.
 * That approach consumes a variable number of floats depending on how many
 * collisions occur, so a verifier replaying the same seeds cannot line up its
 * stream with the server's, and every card after the first repeat disagrees.
 * A shuffle consumes exactly n-1 floats, always.
 *
 * @param {number} n
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @returns {number[]}
 */
export function shuffle(n, serverSeed, clientSeed, nonce) {
  const order = Array.from({ length: n }, (_, i) => i);
  const f = floats(serverSeed, clientSeed, nonce, Math.max(0, n - 1));
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(f[n - 1 - i] * (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }
  return order;
}

/**
 * Picks `k` distinct values from [0, n) — mines on a grid, keno draws.
 * Implemented as a partial shuffle so it stays stream-aligned for the same
 * reason as above.
 *
 * @param {number} n
 * @param {number} k
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @returns {number[]} sorted ascending
 */
export function pick(n, k, serverSeed, clientSeed, nonce) {
  return shuffle(n, serverSeed, clientSeed, nonce)
    .slice(0, k)
    .sort((a, b) => a - b);
}

/**
 * The crash / limbo multiplier.
 *
 * Takes a 52-bit integer from the stream and maps it to a curve whose tail is
 * heavy: most rounds bust early, a few run a long way. `houseEdgeBp` is applied
 * as an outright bust chance (the "instant 1.00x"), which is how the real games
 * do it — folding the edge into the curve instead would make the published
 * multiplier distribution a lie.
 *
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @param {number} [houseEdgeBp] basis points, e.g. 100 = 1%
 * @returns {number} multiplier, >= 1, two decimals
 */
export function crashPoint(serverSeed, clientSeed, nonce, houseEdgeBp = 100) {
  const raw = bytes(serverSeed, clientSeed, nonce, 8);

  // ==========================================================================
  // BIGINT IS REQUIRED HERE. THIS IS NOT DEFENSIVE STYLE.
  // ==========================================================================
  //
  // Seven bytes is 56 bits, and `value * 256 + byte` in normal JS numbers goes
  // past 2^53 — the point where a double can no longer represent every integer.
  // The low bits are then silently rounded, which makes `value` land on a
  // multiple of a power of two far more often than chance allows.
  //
  // That is not a rounding nicety: `value % 100 === 0` is the 1% house edge,
  // and with rounded low bits it fired on 4.5% of rounds instead. The curve was
  // visibly wrong and nothing threw. `npm run verify:fair` is what found it, by
  // checking the distribution rather than only the arithmetic.
  //
  // Accumulate in BigInt, reduce mod 2^52, and only then convert — 2^52 is
  // below 2^53, so that conversion is exact.
  let big = 0n;
  for (let i = 0; i < 7; i += 1) big = big * 256n + BigInt(raw[i]);
  const value = Number(big % (2n ** 52n));

  const e = 2 ** 52;

  // The house's cut, taken as an outright bust.
  if (value % Math.floor(10_000 / houseEdgeBp) === 0) return 1.0;

  const result = Math.floor((100 * e - value) / (e - value)) / 100;
  return Math.max(1, Math.round(result * 100) / 100);
}

/**
 * Where the bytes for a given bet actually came from — shown in the verifier so
 * a player can follow the arithmetic rather than being told to trust it.
 *
 * @param {string} serverSeed
 * @param {string} clientSeed
 * @param {number} nonce
 * @returns {{ message: string, hmac: string }}
 */
export function trace(serverSeed, clientSeed, nonce) {
  return {
    message: `${clientSeed}:${nonce}:0`,
    hmac: block(serverSeed, clientSeed, nonce, 0).toString("hex"),
  };
}
