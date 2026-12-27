/**
 * Checks the "up to Nx" on every lobby tile against the actual paytable.
 *
 *   npx tsx --tsconfig tsconfig.test.json scripts/max-wins.ts
 *
 * The tile is a claim about the game. If the paytable cannot pay it, the tile is
 * false advertising; if the paytable can pay far more, the game is undersold.
 * Both are worth catching, and neither shows up in an RTP average.
 */

import { GAMES } from "@/lib/games";
import { SYMBOLS as SCRATCH } from "@/server/games/scratch";
import { SYMBOLS as SLOTS, LINES, STRIPS, FREE_SPIN_MULTIPLIER } from "@/server/games/slots";
import { plinkoTable } from "@/server/games/plinko";
import { minesMultiplier, TILES } from "@/server/games/mines";
import { PAYTABLE as VIDEO_POKER } from "@shared/video-poker.mjs";

const claimed = Object.fromEntries(GAMES.map((g) => [g.key, g.maxWin]));

const actual: Record<string, number> = {};

actual.scratch = Math.max(...SCRATCH.flatMap((s) => [...s.pays]));

/**
 * Slots: the paytable's biggest number is NOT the biggest win.
 *
 * `max(pays)` is the five-wild row, and five wilds is unreachable — the wild
 * sits only on reels 2, 3 and 4 (see STRIPS), which is deliberate and is what
 * stops the top row blowing the RTP past 100%. A checker that ignores the
 * strips reports a ceiling the machine physically cannot pay.
 *
 * So: only symbols present on ALL FIVE strips can make five of a kind. The
 * result is then tripled, because the free-spin round multiplies every win.
 */
const reachableOnAllReels = SLOTS.map((_, symbol) =>
  STRIPS.every((strip) => strip.includes(symbol)),
);
const bestFiveOfAKind = Math.max(
  ...SLOTS.map((s, i) => (reachableOnAllReels[i] ? s.pays[4] : 0)),
);
actual.slots = (bestFiveOfAKind / LINES) * FREE_SPIN_MULTIPLIER;
actual.plinko = Math.max(
  ...(["low", "medium", "high"] as const).flatMap((risk) =>
    Array.from({ length: 9 }, (_, i) => Math.max(...plinkoTable(risk, i + 8))),
  ),
);
actual["video-poker"] = Math.max(...VIDEO_POKER.map((row) => row.pays));

// Mines peaks in the MIDDLE, not at 24 mines: the multiplier is C(25,k)/C(25-m,k)
// and the binomial coefficient is largest around k = 12.
let mines = 0;
for (let m = 1; m < TILES; m += 1) mines = Math.max(mines, minesMultiplier(m, TILES - m, 100));
actual.mines = mines;

const fmt = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1_000 ? `${Math.round(n / 1000)}k` : `${Math.round(n)}`;

console.log("game        tile says      paytable allows");
console.log("-".repeat(50));

let mismatches = 0;
for (const [key, value] of Object.entries(actual)) {
  const claim = String(claimed[key] ?? "-");
  const real = `${fmt(value)}x`;

  // Compare loosely: the tile is rounded marketing copy, so only flag a claim
  // that is materially wrong — more than the game can pay, or less than half
  // what it can.
  const claimNumber = Number(claim.replace(/[^0-9.]/g, "")) * (/M/i.test(claim) ? 1_000_000 : /k/i.test(claim) ? 1_000 : 1);
  const bad = Number.isFinite(claimNumber) && claimNumber > 0 && (claimNumber > value * 1.05 || claimNumber < value * 0.4);

  if (bad) mismatches += 1;
  console.log(
    `${key.padEnd(12)}${claim.padEnd(15)}${real.padEnd(12)}${bad ? "  <-- MISMATCH" : ""}`,
  );
}

console.log(
  `\n${mismatches === 0 ? "PASS" : `FAIL: ${mismatches} tile(s) advertise a max win the paytable cannot back`}`,
);
process.exit(mismatches === 0 ? 0 : 1);
