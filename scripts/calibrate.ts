/**
 * Paytable calibration.
 *
 *   npx tsx --tsconfig tsconfig.test.json scripts/calibrate.ts
 *
 * A diagnostic, not a test. It reports the frequency of each winning outcome so
 * a paytable can be reasoned about rather than guessed at, and reports the scale
 * factor that would move a game's RTP onto a target.
 *
 * Kept in the repo because "why is this number 3.2 and not 4" is the question
 * every paytable eventually raises, and the answer should be reproducible.
 */

import { createRng } from "@/server/games/types";
import { getInstantEngine } from "@/server/games/registry";
import { newServerSeed } from "@shared/fair.mjs";
import { PANELS, SYMBOLS as SCRATCH_SYMBOLS } from "@/server/games/scratch";
import { SYMBOLS as SLOT_SYMBOLS } from "@/server/games/slots";

const ROUNDS = 300_000;
const STAKE = 10_000;

function simulate(key: string, input: unknown, edgeBp = 0) {
  const engine = getInstantEngine(key)!;
  const parsed = engine.parse(input);
  const serverSeed = newServerSeed();

  let staked = 0;
  let returned = 0;
  let wins = 0;
  const buckets = new Map<string, { hits: number; paid: number }>();

  for (let nonce = 1; nonce <= ROUNDS; nonce += 1) {
    const rng = createRng(serverSeed, "calibrate", nonce);
    const r = engine.play(parsed, rng, { houseEdgeBp: edgeBp, stake: STAKE });

    staked += STAKE;
    returned += Math.floor(STAKE * r.multiplier);
    if (r.multiplier > 0) wins += 1;

    // Attribute the payout to whatever the engine says caused it.
    const label =
      (r.detail.winningSymbol as string) ??
      (r.detail.freeSpinCount ? "free-spins" : r.multiplier > 0 ? "line-win" : "no-win");
    const bucket = buckets.get(label) ?? { hits: 0, paid: 0 };
    bucket.hits += 1;
    bucket.paid += r.multiplier;
    buckets.set(label, bucket);
  }

  const rtp = returned / staked;

  console.log(`\n${key}`);
  console.log(`  RTP        ${(rtp * 100).toFixed(2)}%`);
  console.log(`  hit rate   ${((wins / ROUNDS) * 100).toFixed(2)}%`);
  console.log(`  scale to hit 95%: x${(0.95 / rtp).toFixed(4)}`);
  console.log(`  contribution by outcome:`);

  for (const [label, bucket] of [...buckets].sort((a, b) => b[1].paid - a[1].paid)) {
    if (bucket.paid === 0 && label !== "no-win") continue;
    console.log(
      `    ${label.padEnd(14)} ${((bucket.hits / ROUNDS) * 100).toFixed(2).padStart(6)}% of rounds` +
        `  contributes ${((bucket.paid / ROUNDS) * 100).toFixed(2).padStart(7)}% RTP`,
    );
  }

  return rtp;
}

console.log("=".repeat(72));
console.log(`Calibration over ${ROUNDS.toLocaleString()} rounds per game`);
console.log("=".repeat(72));

console.log(`\nscratch: ${PANELS} panels drawn from ${SCRATCH_SYMBOLS.length} symbols`);
console.log("  expected count of each symbol across the card:");
for (const s of SCRATCH_SYMBOLS) {
  console.log(
    `    ${s.key.padEnd(8)} weight ${String(s.weight).padStart(3)}/1000` +
      `  -> ${(PANELS * (s.weight / 1000)).toFixed(2)} expected on a ${PANELS}-panel card` +
      `  pays@3 ${s.pays[3]}x`,
  );
}
simulate("scratch", {});

console.log(`\nslots: ${SLOT_SYMBOLS.length} symbols`);
simulate("slots", {});
