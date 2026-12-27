/**
 * The provably-fair derivation, reimplemented for the browser.
 *
 * ============================================================================
 * THIS IS A SECOND IMPLEMENTATION ON PURPOSE. THAT IS THE POINT.
 * ============================================================================
 *
 * `shared/fair.mjs` runs on the server and uses `node:crypto`, which does not
 * exist in a browser. The obvious fix is to make one isomorphic module and use
 * it in both places — and for most shared logic in this codebase that is
 * exactly what happens (see shared/cards.mjs, shared/chips.mjs).
 *
 * Not here. A verifier that runs the SAME code as the thing it verifies proves
 * only that the code is self-consistent. If the derivation had a bug, or a back
 * door, the verifier would reproduce it faithfully and report a match.
 *
 * An independent reimplementation, written from the published construction
 * rather than shared with it, is a real check: HMAC-SHA256 over
 * `clientSeed:nonce:cursor` keyed by the server seed, four bytes per float,
 * base-256. Anyone can write a third one in Python and get the same numbers —
 * and if this file and shared/fair.mjs ever disagree, that disagreement is the
 * finding, not a build error to paper over.
 *
 * Uses SubtleCrypto, which is available on any secure origin (and on
 * localhost). It is async, unlike the server's synchronous version.
 */

const encoder = new TextEncoder();

const hex = (buffer: ArrayBuffer) =>
  [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** sha256(serverSeed), to compare against the hash you were shown. */
export async function sha256(input: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", encoder.encode(input)));
}

async function hmacBlock(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  cursor: number,
): Promise<Uint8Array> {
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

export async function bytes(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number,
): Promise<number[]> {
  const out: number[] = [];
  let cursor = 0;

  while (out.length < count) {
    const block = await hmacBlock(serverSeed, clientSeed, nonce, cursor);
    for (let i = 0; i < block.length && out.length < count; i += 1) out.push(block[i]);
    cursor += 1;
  }

  return out;
}

export async function floats(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number,
): Promise<number[]> {
  const raw = await bytes(serverSeed, clientSeed, nonce, count * 4);
  const out: number[] = [];

  for (let i = 0; i < count; i += 1) {
    const o = i * 4;
    out.push(raw[o] / 256 + raw[o + 1] / 256 ** 2 + raw[o + 2] / 256 ** 3 + raw[o + 3] / 256 ** 4);
  }

  return out;
}

export async function ints(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number,
  max: number,
): Promise<number[]> {
  return (await floats(serverSeed, clientSeed, nonce, count)).map((f) => Math.floor(f * max));
}

/** Fisher-Yates driven by the same stream — n-1 floats, always. */
export async function shuffle(
  n: number,
  serverSeed: string,
  clientSeed: string,
  nonce: number,
): Promise<number[]> {
  const order = Array.from({ length: n }, (_, i) => i);
  const f = await floats(serverSeed, clientSeed, nonce, Math.max(0, n - 1));

  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(f[n - 1 - i] * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }

  return order;
}

/** The crash / limbo curve. */
export async function crashPoint(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  houseEdgeBp = 100,
): Promise<number> {
  const raw = await bytes(serverSeed, clientSeed, nonce, 8);

  // BigInt, for the reason spelled out in shared/fair.mjs: seven bytes is 56
  // bits, and accumulating that in a double loses the low bits — which shows up
  // as the house edge firing several times too often rather than as an error.
  let big = 0n;
  for (let i = 0; i < 7; i += 1) big = big * 256n + BigInt(raw[i]);
  const value = Number(big % (2n ** 52n));

  const e = 2 ** 52;
  if (value % Math.floor(10_000 / houseEdgeBp) === 0) return 1.0;

  return Math.max(1, Math.round((Math.floor((100 * e - value) / (e - value)) / 100) * 100) / 100);
}

/** The message and HMAC behind a bet, so the arithmetic can be followed by hand. */
export async function trace(serverSeed: string, clientSeed: string, nonce: number) {
  const block = await hmacBlock(serverSeed, clientSeed, nonce, 0);
  return {
    message: `${clientSeed}:${nonce}:0`,
    hmac: [...block].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
  };
}
