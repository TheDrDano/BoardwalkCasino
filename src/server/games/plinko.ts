import "server-only";

import { z } from "zod";

import type { InstantEngine } from "./types";

/**
 * Plinko.
 *
 * A ball falls through `rows` pegs, going left or right at each one, and lands
 * in one of `rows + 1` buckets. The landing bucket follows a binomial
 * distribution, so the middle is common and the edges are rare — which is why
 * the payout tables below are U-shaped.
 *
 * THE PATH IS THE RESULT, NOT A DECORATION. The client animates the ball using
 * the `path` array the server returns, so what the player watches is the actual
 * sequence of bounces the seed produced. Animating a random-looking path and
 * then snapping to a server-decided bucket is what most implementations do, and
 * it makes the whole provably-fair claim theatre.
 */

const input = z.object({
  rows: z.union([
    z.literal(8),
    z.literal(9),
    z.literal(10),
    z.literal(11),
    z.literal(12),
    z.literal(13),
    z.literal(14),
    z.literal(15),
    z.literal(16),
  ]),
  risk: z.enum(["low", "medium", "high"]),
});

export type PlinkoInput = z.infer<typeof input>;

/**
 * Payout per bucket, from leftmost to rightmost. Symmetric.
 *
 * These are the industry-standard tables. They are tuned so that the sum of
 * (payout × binomial probability) lands just under 1.00 — that shortfall IS the
 * house edge, which is why they cannot be adjusted freely. Changing one number
 * here changes the edge, and the game's `houseEdgeBp` config does NOT apply to
 * Plinko: the table is the edge.
 */
const TABLES: Record<PlinkoInput["risk"], Record<number, number[]>> = {
  low: {
    8: [5.6, 2.1, 1.1, 1, 0.5, 1, 1.1, 2.1, 5.6],
    9: [5.6, 2, 1.6, 1, 0.7, 0.7, 1, 1.6, 2, 5.6],
    10: [8.9, 3, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 3, 8.9],
    11: [8.4, 3, 1.9, 1.3, 1, 0.7, 0.7, 1, 1.3, 1.9, 3, 8.4],
    12: [10, 3, 1.6, 1.4, 1.1, 1, 0.5, 1, 1.1, 1.4, 1.6, 3, 10],
    13: [8.1, 4, 3, 1.9, 1.2, 0.9, 0.7, 0.7, 0.9, 1.2, 1.9, 3, 4, 8.1],
    14: [7.1, 4, 1.9, 1.4, 1.3, 1.1, 1, 0.5, 1, 1.1, 1.3, 1.4, 1.9, 4, 7.1],
    15: [15, 8, 3, 2, 1.5, 1.1, 1, 0.7, 0.7, 1, 1.1, 1.5, 2, 3, 8, 15],
    16: [16, 9, 2, 1.4, 1.4, 1.2, 1.1, 1, 0.5, 1, 1.1, 1.2, 1.4, 1.4, 2, 9, 16],
  },
  medium: {
    8: [13, 3, 1.3, 0.7, 0.4, 0.7, 1.3, 3, 13],
    9: [18, 4, 1.7, 0.9, 0.5, 0.5, 0.9, 1.7, 4, 18],
    10: [22, 5, 2, 1.4, 0.6, 0.4, 0.6, 1.4, 2, 5, 22],
    11: [24, 6, 3, 1.8, 0.7, 0.5, 0.5, 0.7, 1.8, 3, 6, 24],
    12: [33, 11, 4, 2, 1.1, 0.6, 0.3, 0.6, 1.1, 2, 4, 11, 33],
    13: [43, 13, 6, 3, 1.3, 0.7, 0.4, 0.4, 0.7, 1.3, 3, 6, 13, 43],
    14: [58, 15, 7, 4, 1.9, 1, 0.5, 0.2, 0.5, 1, 1.9, 4, 7, 15, 58],
    15: [88, 18, 11, 5, 3, 1.3, 0.5, 0.3, 0.3, 0.5, 1.3, 3, 5, 11, 18, 88],
    16: [110, 41, 10, 5, 3, 1.5, 1, 0.5, 0.3, 0.5, 1, 1.5, 3, 5, 10, 41, 110],
  },
  high: {
    8: [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29],
    9: [43, 7, 2, 0.6, 0.2, 0.2, 0.6, 2, 7, 43],
    10: [76, 10, 3, 0.9, 0.3, 0.2, 0.3, 0.9, 3, 10, 76],
    11: [120, 14, 5.2, 1.4, 0.4, 0.2, 0.2, 0.4, 1.4, 5.2, 14, 120],
    12: [170, 24, 8.1, 2, 0.7, 0.2, 0.2, 0.2, 0.7, 2, 8.1, 24, 170],
    13: [260, 37, 11, 4, 1, 0.2, 0.2, 0.2, 0.2, 1, 4, 11, 37, 260],
    14: [420, 56, 18, 5, 1.9, 0.3, 0.2, 0.2, 0.2, 0.3, 1.9, 5, 18, 56, 420],
    15: [620, 83, 27, 8, 3, 0.5, 0.2, 0.2, 0.2, 0.2, 0.5, 3, 8, 27, 83, 620],
    16: [1000, 130, 26, 9, 4, 2, 0.2, 0.2, 0.2, 0.2, 0.2, 2, 4, 9, 26, 130, 1000],
  },
};

export function plinkoTable(risk: PlinkoInput["risk"], rows: number): number[] {
  return TABLES[risk][rows];
}

export const plinkoEngine: InstantEngine<PlinkoInput> = {
  key: "plinko",
  stateful: false,

  parse: (raw) => input.parse(raw),

  play(bet, rng) {
    // One float per peg. `>= 0.5` goes right. Typed as number[] rather than
    // letting it infer (0|1)[], which makes the sum below a type error.
    const path: number[] = rng.floats(bet.rows).map((f) => (f >= 0.5 ? 1 : 0));
    const bucket = path.reduce((sum, step) => sum + step, 0);

    const table = plinkoTable(bet.risk, bet.rows);
    const multiplier = table[bucket];

    return {
      multiplier,
      detail: {
        rows: bet.rows,
        risk: bet.risk,
        path,
        bucket,
        multiplier,
        table,
      },
    };
  },
};
