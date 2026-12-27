import "server-only";

import { z } from "zod";

import type { InstantEngine } from "./types";

/**
 * Dice.
 *
 * The roll is one of 10,000 equally likely outcomes, displayed as 0.00–99.99.
 *
 * WORKING IN INTEGER HUNDREDTHS IS NOT COSMETIC. If the roll were a raw float
 * and the comparison were `roll < target`, then "roll under 50.00" and "roll
 * under 49.999999" would be different bets that the UI renders identically, and
 * the win chance the player is shown would be subtly wrong. Ten thousand
 * discrete outcomes means the chance printed on screen is the chance exactly.
 */

const TOTAL_OUTCOMES = 10_000;

/** Below 0.01 there are no winning outcomes; above 98.99 the same in reverse. */
const input = z.object({
  target: z
    .number()
    .min(0.01)
    .max(98.99)
    // Snapped to hundredths so the outcome count below is always an integer.
    .transform((value) => Math.round(value * 100) / 100),
  direction: z.enum(["under", "over"]),
});

export type DiceInput = z.infer<typeof input>;

/**
 * How many of the 10,000 outcomes win.
 *
 * `under 50` wins on 0.00–49.99 → 5,000 outcomes.
 * `over 50`  wins on 50.01–99.99 → 4,999 outcomes.
 *
 * The asymmetry is real and deliberate: 50.00 itself loses both bets. Papering
 * over it by making one of them inclusive would hand the player a free 0.01%
 * on one side of the slider and nothing on the other.
 */
export function winningOutcomes(input: DiceInput): number {
  const targetHundredths = Math.round(input.target * 100);
  return input.direction === "under"
    ? targetHundredths
    : TOTAL_OUTCOMES - targetHundredths - 1;
}

/**
 * The payout, with the house edge taken off the fair price.
 *
 * fair = total / winning. A 50% bet is fairly priced at 2.00x; a 1% edge makes
 * it 1.98x. Rounded DOWN to hundredths — rounding up would occasionally give
 * back more than the edge allows on the long tail, where the multiplier is in
 * the thousands and a rounding step is worth real chips.
 */
export function diceMultiplier(input: DiceInput, houseEdgeBp: number): number {
  const winning = winningOutcomes(input);
  if (winning <= 0) return 0;
  const fair = TOTAL_OUTCOMES / winning;
  const withEdge = fair * (1 - houseEdgeBp / 10_000);
  return Math.floor(withEdge * 100) / 100;
}

export const diceEngine: InstantEngine<DiceInput> = {
  key: "dice",
  stateful: false,

  parse: (raw) => input.parse(raw),

  play(bet, rng, ctx) {
    const roll = rng.ints(1, TOTAL_OUTCOMES)[0] / 100;

    const won =
      bet.direction === "under" ? roll < bet.target : roll > bet.target;

    const multiplier = won ? diceMultiplier(bet, ctx.houseEdgeBp) : 0;

    return {
      multiplier,
      detail: {
        roll: Number(roll.toFixed(2)),
        target: bet.target,
        direction: bet.direction,
        won,
        winChance: (winningOutcomes(bet) / TOTAL_OUTCOMES) * 100,
      },
    };
  },
};
