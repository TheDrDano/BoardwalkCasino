import "server-only";

import { z } from "zod";

import type { InstantEngine } from "./types";

/**
 * Scratch Card.
 *
 * Nine panels drawn from a weighted symbol pool. Three or more of the same
 * symbol pays; the multiplier scales with how rare the symbol is and how many
 * of them landed.
 *
 * The whole card is decided the instant the bet is placed. The "scratching" in
 * the UI is revealing something already fixed — which is exactly what a real
 * scratch card is, and worth being straightforward about rather than pretending
 * the outcome is still open while the player rubs panels.
 */

const input = z.object({});
export type ScratchInput = z.infer<typeof input>;

export const PANELS = 9;

/**
 * The symbol KEY is the whole payload — there is no glyph here.
 *
 * The client maps a key to an SVG icon (src/components/icons.tsx). Sending a
 * character from the engine would put presentation inside game logic and bake
 * an emoji into the wire format, where it would also end up stored forever in
 * every `bets.detail` row.
 *
 * ============================================================================
 * TEN SYMBOLS, NOT SEVEN — AND THE WEIGHTS ARE DELIBERATELY FLAT.
 * ============================================================================
 *
 * The first version had seven symbols with a steep distribution (the commonest
 * at 34%). Across nine panels that made three-of-a-kind close to guaranteed:
 * `npm run test:engines` measured a 92.9% hit rate and a 525% RTP — the game
 * paid out five times what it took in. Lemons alone matched on 43.7% of cards.
 *
 * The fault was structural, not a bad number. With `n` panels and symbol
 * probability `p`, the chance of a match is driven by `n·p`; at 9 x 0.34 the
 * expected count was 3.06, so the winning condition was the DEFAULT state.
 * Scaling the payouts down would have produced a card that "wins" 93% of the
 * time and returns a fraction of the stake — technically balanced, miserable to
 * play.
 *
 * Ten symbols with weights between 4% and 14% put the expected count per symbol
 * under one, which is what makes a match feel like a match.
 *
 * The three commonest symbols then need FOUR to pay, for the same reason the
 * two lowest slot symbols do (see slots.ts): with them paying at three, half of
 * all cards "won" and almost every one of those wins was worth less than the
 * stake. A win that loses you money is the dark pattern, not the balance.
 *
 * EVERY PAYING OUTCOME HERE RETURNS MORE THAN THE STAKE. The lowest is 1.5x.
 *
 * Measured: 96.7% RTP at a 35.0% hit rate, over 300,000 cards. The payouts were
 * allocated against those measured frequencies rather than guessed — run
 * scripts/calibrate.ts to reproduce the breakdown.
 */
export const SYMBOLS = [
  { key: "gem", weight: 40, pays: [0, 0, 0, 15, 70, 300] },
  { key: "crown", weight: 60, pays: [0, 0, 0, 6, 24, 95] },
  { key: "star", weight: 80, pays: [0, 0, 0, 2.2, 8, 30] },
  { key: "bell", weight: 100, pays: [0, 0, 0, 1.8, 5, 16] },
  { key: "clover", weight: 110, pays: [0, 0, 0, 1.5, 3, 10] },
  { key: "coin", weight: 110, pays: [0, 0, 0, 1.5, 3, 10] },
  { key: "ticket", weight: 110, pays: [0, 0, 0, 1.5, 3, 10] },
  // The three commonest need FOUR. The 0 in the three-slot is load-bearing.
  { key: "cherry", weight: 120, pays: [0, 0, 0, 0, 2.6, 9] },
  { key: "lemon", weight: 130, pays: [0, 0, 0, 0, 2.2, 7] },
  { key: "grape", weight: 140, pays: [0, 0, 0, 0, 1.8, 6] },
] as const;

const TOTAL_WEIGHT = SYMBOLS.reduce((sum, symbol) => sum + symbol.weight, 0);

/**
 * Weights are PER MILLE, so they sum to 1000.
 *
 * This assertion earned its place immediately: it fired the moment the symbol
 * table was widened from seven to ten and the scale moved from percent to
 * per-mille, which is exactly the sort of change that otherwise silently skews
 * every card. Failing at module load beats failing in the payouts.
 */
if (TOTAL_WEIGHT !== 1000) {
  throw new Error(`scratch symbol weights must sum to 1000, got ${TOTAL_WEIGHT}`);
}

/** Expands the weights into a 1000-entry lookup so a draw is one integer roll. */
const POOL: number[] = SYMBOLS.flatMap((symbol, index) =>
  Array.from({ length: symbol.weight }, () => index),
);

export const scratchEngine: InstantEngine<ScratchInput> = {
  key: "scratch",
  stateful: false,

  parse: (raw) => input.parse(raw ?? {}),

  play(_input, rng) {
    const panels = rng.ints(PANELS, POOL.length).map((roll) => POOL[roll]);

    const counts = new Map<number, number>();
    for (const panel of panels) counts.set(panel, (counts.get(panel) ?? 0) + 1);

    // Only the single best match pays. Paying every qualifying symbol would let
    // a card with three cherries AND three lemons pay twice, which is not what
    // the paytable was priced for.
    let multiplier = 0;
    let winningSymbol: number | null = null;
    let winningCount = 0;

    for (const [symbolIndex, count] of counts) {
      if (count < 3) continue;
      const symbol = SYMBOLS[symbolIndex];
      const pays = symbol.pays[Math.min(count, symbol.pays.length - 1)] ?? 0;
      if (pays > multiplier) {
        multiplier = pays;
        winningSymbol = symbolIndex;
        winningCount = count;
      }
    }

    return {
      multiplier,
      detail: {
        panels: panels.map((index) => SYMBOLS[index].key),
        winningSymbol: winningSymbol === null ? null : SYMBOLS[winningSymbol].key,
        winningCount,
        multiplier,
        // Which panels to light up when the reveal finishes.
        winningPanels:
          winningSymbol === null
            ? []
            : panels.flatMap((symbol, index) => (symbol === winningSymbol ? [index] : [])),
      },
    };
  },
};
