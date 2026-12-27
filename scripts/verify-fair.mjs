/**
 * Cross-checks the two independent fairness implementations.
 *
 *   npm run verify:fair
 *
 * ============================================================================
 * WHY THIS SCRIPT IS THE MOST IMPORTANT TEST IN THE PRODUCT
 * ============================================================================
 *
 * `shared/fair.mjs` produces every result the casino pays out.
 * `src/lib/verify-browser.ts` is what a player uses to check those results.
 *
 * They are written separately on purpose (see the header of verify-browser.ts):
 * a verifier that shares code with the thing it verifies proves only that the
 * code agrees with itself. The cost of that decision is that the two can drift
 * — and a drifted verifier tells honest players their honest wins were faked.
 *
 * So: this script runs both over the same random inputs and asserts they agree
 * on the seed hash, the float stream, a full 52-card shuffle and the crash
 * curve. If it fails, one of the two files is wrong and the disagreement is the
 * finding.
 *
 * The browser file is TypeScript and cannot be imported by plain node, so the
 * check below is a transcription of it. Keep them in step; the point of the
 * exercise is that transcribing it is easy and sharing it is not allowed.
 */

import * as server from "../shared/fair.mjs";

const TRIALS = 50;

const encoder = new TextEncoder();
const hex = (buffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/* ------------------- transcription of src/lib/verify-browser.ts ----------- */

async function sha256(input) {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(input)));
}

async function hmacBlock(serverSeed, clientSeed, nonce, cursor) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(serverSeed),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${clientSeed}:${nonce}:${cursor}`),
  );
  return new Uint8Array(signature);
}

async function bytes(serverSeed, clientSeed, nonce, count) {
  const out = [];
  let cursor = 0;
  while (out.length < count) {
    const block = await hmacBlock(serverSeed, clientSeed, nonce, cursor);
    for (let i = 0; i < block.length && out.length < count; i += 1) out.push(block[i]);
    cursor += 1;
  }
  return out;
}

async function floats(serverSeed, clientSeed, nonce, count) {
  const raw = await bytes(serverSeed, clientSeed, nonce, count * 4);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const o = i * 4;
    out.push(raw[o] / 256 + raw[o + 1] / 256 ** 2 + raw[o + 2] / 256 ** 3 + raw[o + 3] / 256 ** 4);
  }
  return out;
}

async function shuffle(n, serverSeed, clientSeed, nonce) {
  const order = Array.from({ length: n }, (_, i) => i);
  const f = await floats(serverSeed, clientSeed, nonce, Math.max(0, n - 1));
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(f[n - 1 - i] * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

async function crashPoint(serverSeed, clientSeed, nonce, houseEdgeBp = 100) {
  const raw = await bytes(serverSeed, clientSeed, nonce, 8);
  let big = 0n;
  for (let i = 0; i < 7; i += 1) big = big * 256n + BigInt(raw[i]);
  const value = Number(big % (2n ** 52n));
  const e = 2 ** 52;
  if (value % Math.floor(10_000 / houseEdgeBp) === 0) return 1.0;
  return Math.max(1, Math.round((Math.floor((100 * e - value) / (e - value)) / 100) * 100) / 100);
}

/* ---------------------------------------------------------------- the run - */

let failures = 0;
const fail = (message) => {
  console.error(`  ✗ ${message}`);
  failures += 1;
};

for (let trial = 0; trial < TRIALS; trial += 1) {
  const serverSeed = server.newServerSeed();
  const clientSeed = `client-seed-${trial}`;
  const nonce = trial * 13 + 1;

  if ((await sha256(serverSeed)) !== server.hashServerSeed(serverSeed)) {
    fail(`trial ${trial}: server seed hash disagrees`);
  }

  const serverFloats = server.floats(serverSeed, clientSeed, nonce, 8);
  const browserFloats = await floats(serverSeed, clientSeed, nonce, 8);
  if (JSON.stringify(serverFloats) !== JSON.stringify(browserFloats)) {
    fail(`trial ${trial}: float stream disagrees`);
  }

  // A full deck, because the shuffle is where a stream-alignment bug would
  // show up: it consumes exactly n-1 floats and any drift reorders everything
  // after the first divergence.
  const serverDeck = server.shuffle(52, serverSeed, clientSeed, nonce);
  const browserDeck = await shuffle(52, serverSeed, clientSeed, nonce);
  if (JSON.stringify(serverDeck) !== JSON.stringify(browserDeck)) {
    fail(`trial ${trial}: 52-card shuffle disagrees`);
  }
  if (new Set(serverDeck).size !== 52) {
    fail(`trial ${trial}: shuffle produced duplicate cards`);
  }

  const serverCrash = server.crashPoint(serverSeed, clientSeed, nonce, 100);
  const browserCrash = await crashPoint(serverSeed, clientSeed, nonce, 100);
  if (serverCrash !== browserCrash) {
    fail(`trial ${trial}: crash point disagrees (${serverCrash} vs ${browserCrash})`);
  }
}

/* A crude distribution sanity check on the crash curve. Not a statistical
   proof — just enough to catch a curve that has been broken outright, which is
   the failure that would otherwise be found by players. */
const seed = server.newServerSeed();
const points = Array.from({ length: 20_000 }, (_, i) => server.crashPoint(seed, "dist", i, 100));
const above2 = points.filter((p) => p >= 2).length / points.length;
const instantBust = points.filter((p) => p === 1).length / points.length;

console.log(`\ncrash curve over 20,000 rounds:`);
console.log(`  P(>= 2.00x) = ${(above2 * 100).toFixed(2)}%   (fair curve is ~49.5% after edge)`);
console.log(`  P(= 1.00x)  = ${(instantBust * 100).toFixed(2)}%   (the 1% house edge)`);

/**
 * The bands have to allow for sampling noise, or the test flakes.
 *
 * P(= 1.00x) is ~2%, not ~1%, and both halves are intentional:
 *   - 1% from the explicit house edge (`value % 100 === 0`), and
 *   - ~1% from the curve itself, since `floor((100e - v)/(e - v))/100` is 1.00
 *     for the lowest ~1% of values.
 *
 * The upper bound was originally 2% — exactly the expected value — so roughly
 * half of all runs failed. A test that fails on correct code is worse than no
 * test: it trains you to rerun until green, which is how a real regression gets
 * waved through.
 */
if (above2 < 0.45 || above2 > 0.54) fail(`P(>=2x) outside 45-54%: ${(above2 * 100).toFixed(2)}%`);
if (instantBust < 0.012 || instantBust > 0.03) {
  fail(`instant-bust outside 1.2-3.0%: ${(instantBust * 100).toFixed(2)}%`);
}

if (failures > 0) {
  console.error(`\nFAILED: ${failures} disagreement(s) between the two implementations.`);
  process.exit(1);
}

console.log(
  `\nPASS: ${TRIALS} trials — shared/fair.mjs and the browser verifier agree on the seed hash, the float stream, a 52-card shuffle and the crash curve.`,
);
