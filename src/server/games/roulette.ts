import "server-only";

import { z } from "zod";

import {
  coversFor,
  MAX_BETS,
  mergeBets,
  pocketColor,
  POCKETS,
  settleSpin,
  totalStaked,
  WHEEL_ORDER,
} from "@shared/roulette.mjs";
import type { InstantEngine } from "./types";

/**
 * European roulette. The layout, the payouts and settlement live in shared/roulette.mjs,
 * which the live table uses as well.
 *
 * A spin can carry many bets at once, like a real felt. The chips on the layout are the
 * stake (see `stakeOf`), and the multiplier is relative to that total, so the rest of the
 * system can treat a spin like any other bet.
 */

const betSchema = z
  .object({
    type: z.string().max(12),
    /** The pockets an inside bet covers. Empty for the outside bets, which derive them. */
    numbers: z.array(z.number().int().min(0).max(36)).max(6).default([]),
    /** 0-based, for column and dozen. */
    index: z.number().int().min(0).max(2).optional(),
    /** Credits. */
    amount: z.number().int().positive(),
  })
  .refine((bet) => coversFor(bet) !== null, "That is not a spot on the layout.");

const input = z.object({ bets: z.array(betSchema).min(1).max(MAX_BETS) });

export type RouletteInput = z.infer<typeof input>;

export const rouletteEngine: InstantEngine<RouletteInput> = {
  key: "roulette",
  stateful: false,

  parse: (raw) => ({ bets: mergeBets(input.parse(raw).bets) }),
  stakeOf: (input) => totalStaked(input.bets),

  play(input, rng) {
    const pocket = rng.ints(1, POCKETS)[0];
    const { totalStake, totalReturn, results } = settleSpin(input.bets, pocket);

    return {
      multiplier: totalReturn / totalStake,
      detail: {
        pocket,
        color: pocketColor(pocket),
        wheelIndex: WHEEL_ORDER.indexOf(pocket),
        totalStake,
        totalReturn,
        bets: results,
      },
    };
  },
};
