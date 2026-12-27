import "server-only";

import { z } from "zod";

import { PLINKO_TABLES } from "@shared/plinko.mjs";
import type { InstantEngine } from "./types";

/**
 * Plinko.
 *
 * A ball falls through `rows` pegs, going left or right at each one, and lands
 * in one of `rows + 1` buckets. The landing bucket follows a binomial
 * distribution, so the middle is common and the edges are rare — which is why
 * the payout tables below are U-shaped.
 *
 * THE PATH IS THE RESULT, NOT A DECORATION. The ball on screen goes left or right at every peg
 * exactly as the `path` in the answer says, so what the player watches is what the seed
 * produced. The physics (components/play/physics/plinko.ts) only decide how it gets there.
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

export const plinkoEngine: InstantEngine<PlinkoInput> = {
  key: "plinko",
  stateful: false,

  parse: (raw) => input.parse(raw),

  play(bet, rng) {
    // One float per peg. `>= 0.5` goes right. Typed as number[] rather than
    // letting it infer (0|1)[], which makes the sum below a type error.
    const path: number[] = rng.floats(bet.rows).map((f) => (f >= 0.5 ? 1 : 0));
    const bucket = path.reduce((sum, step) => sum + step, 0);

    const table = PLINKO_TABLES[bet.risk][bet.rows];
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
