import "server-only";

import { z } from "zod";

import type { InstantEngine } from "./types";

/**
 * European roulette — single zero, 37 pockets.
 *
 * SINGLE ZERO, NOT DOUBLE. The American wheel's extra pocket takes the edge
 * from 2.70% to 5.26%, which is nearly twice as expensive for a game that looks
 * identical on screen. There is no reason to build the worse one.
 *
 * A spin can carry many bets at once, exactly like the real felt. The engine
 * therefore returns a multiplier over the TOTAL staked across all of them,
 * which is what lets the rest of the system treat roulette like every other
 * game — one stake in, one multiplier out — without a special case in the
 * wallet.
 */

export const POCKETS = 37;

export const RED_NUMBERS = new Set([
  1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36,
]);

/** The physical order of the pockets, used to animate the ball realistically. */
export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

export const isRed = (pocket: number) => RED_NUMBERS.has(pocket);
export const isBlack = (pocket: number) => pocket !== 0 && !RED_NUMBERS.has(pocket);

const betSchema = z.object({
  type: z.enum([
    "straight", // one number      35:1
    "split", //    two adjacent    17:1
    "street", //   a row of three  11:1
    "corner", //   four            8:1
    "sixline", //  two rows        5:1
    "column", //   twelve          2:1
    "dozen", //    twelve          2:1
    "red",
    "black",
    "odd",
    "even",
    "low", //      1-18            1:1
    "high", //     19-36           1:1
  ]),
  /** The pockets this bet covers. Empty for the outside bets, which derive them. */
  numbers: z.array(z.number().int().min(0).max(36)).max(6).default([]),
  /** 0-based, for column and dozen. */
  index: z.number().int().min(0).max(2).optional(),
  /** Credits. */
  amount: z.number().int().positive(),
});

const input = z.object({
  bets: z.array(betSchema).min(1).max(40),
});

export type RouletteBet = z.infer<typeof betSchema>;
export type RouletteInput = z.infer<typeof input>;

/**
 * How many pockets a bet covers, and what it pays.
 *
 * Payout is expressed as a MULTIPLIER on that bet's own stake — 36 for a
 * straight-up, not 35 — because the stake is returned along with the winnings.
 * Storing the "35:1" form and adding one at settlement time is the version that
 * eventually gets added twice somewhere.
 */
function resolveBet(bet: RouletteBet): { covers: number[]; multiplier: number } {
  switch (bet.type) {
    case "straight":
      return { covers: bet.numbers.slice(0, 1), multiplier: 36 };
    case "split":
      return { covers: bet.numbers.slice(0, 2), multiplier: 18 };
    case "street":
      return { covers: bet.numbers.slice(0, 3), multiplier: 12 };
    case "corner":
      return { covers: bet.numbers.slice(0, 4), multiplier: 9 };
    case "sixline":
      return { covers: bet.numbers.slice(0, 6), multiplier: 6 };
    case "column": {
      const column = bet.index ?? 0;
      return {
        covers: Array.from({ length: 12 }, (_, i) => i * 3 + column + 1),
        multiplier: 3,
      };
    }
    case "dozen": {
      const dozen = bet.index ?? 0;
      return {
        covers: Array.from({ length: 12 }, (_, i) => dozen * 12 + i + 1),
        multiplier: 3,
      };
    }
    case "red":
      return { covers: [...RED_NUMBERS], multiplier: 2 };
    case "black":
      return {
        covers: Array.from({ length: 36 }, (_, i) => i + 1).filter(isBlack),
        multiplier: 2,
      };
    case "odd":
      return {
        covers: Array.from({ length: 36 }, (_, i) => i + 1).filter((n) => n % 2 === 1),
        multiplier: 2,
      };
    case "even":
      return {
        covers: Array.from({ length: 36 }, (_, i) => i + 1).filter((n) => n % 2 === 0),
        multiplier: 2,
      };
    case "low":
      return { covers: Array.from({ length: 18 }, (_, i) => i + 1), multiplier: 2 };
    case "high":
      return { covers: Array.from({ length: 18 }, (_, i) => i + 19), multiplier: 2 };
  }
}

/**
 * Settles a spin. Exported because the LIVE roulette table in the realtime
 * service settles the identical bet grid, and two implementations of a payout
 * table is how one of them ends up wrong.
 */
export function settleSpin(
  bets: RouletteBet[],
  pocket: number,
): { totalStake: number; totalReturn: number; results: Array<{ bet: RouletteBet; won: boolean; payout: number }> } {
  let totalStake = 0;
  let totalReturn = 0;

  const results = bets.map((bet) => {
    const { covers, multiplier } = resolveBet(bet);
    // ZERO LOSES EVERY OUTSIDE BET. No "en prison", no half-back rule — those
    // are table variants, and mixing one in silently would change the edge from
    // the 2.70% printed on the tile.
    const won = covers.includes(pocket);
    const payout = won ? Math.floor(bet.amount * multiplier) : 0;

    totalStake += bet.amount;
    totalReturn += payout;

    return { bet, won, payout };
  });

  return { totalStake, totalReturn, results };
}

export const rouletteEngine: InstantEngine<RouletteInput> = {
  key: "roulette",
  stateful: false,

  parse: (raw) => input.parse(raw),

  play(input, rng) {
    const pocket = rng.ints(1, POCKETS)[0];
    const { totalStake, totalReturn, results } = settleSpin(input.bets, pocket);

    return {
      // The wallet charged the sum of the individual bets, so the multiplier is
      // relative to that same sum.
      multiplier: totalStake > 0 ? totalReturn / totalStake : 0,
      detail: {
        pocket,
        color: pocket === 0 ? "green" : isRed(pocket) ? "red" : "black",
        wheelIndex: WHEEL_ORDER.indexOf(pocket),
        totalStake,
        totalReturn,
        bets: results.map((r) => ({
          type: r.bet.type,
          numbers: r.bet.numbers,
          index: r.bet.index,
          amount: r.bet.amount,
          won: r.won,
          payout: r.payout,
        })),
      },
    };
  },
};
