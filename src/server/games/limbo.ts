import "server-only";

import { z } from "zod";

import type { InstantEngine } from "./types";

/**
 * Limbo.
 *
 * The server rolls a multiplier off the same heavy-tailed curve that drives
 * Crash; the player names a target beforehand and is paid it if the roll
 * reaches it.
 *
 * It is Crash with the suspense removed — which sounds like a lesser game and
 * is in fact the point. Crash makes you decide under time pressure. Limbo makes
 * you commit up front, so it is the game people use to chase a specific number.
 */

const input = z.object({
  /**
   * 1e6 is the ceiling because the curve is derived from 52 bits: beyond about
   * a million the outcomes become so sparse that the printed win chance stops
   * matching the actual one.
   */
  target: z.number().min(1.01).max(1_000_000),
});

export type LimboInput = z.infer<typeof input>;

export const limboEngine: InstantEngine<LimboInput> = {
  key: "limbo",
  stateful: false,

  parse: (raw) => input.parse(raw),

  play(bet, rng, ctx) {
    const target = Math.floor(bet.target * 100) / 100;
    const roll = rng.crashPoint(ctx.houseEdgeBp);
    const won = roll >= target;

    return {
      multiplier: won ? target : 0,
      detail: {
        roll,
        target,
        won,
        // The curve is P(roll >= t) = 1/t before the edge, which is what makes
        // it fair to pay exactly the target. Shown so the player can see the
        // price they are getting rather than inferring it.
        winChance: (100 / target) * (1 - ctx.houseEdgeBp / 10_000),
      },
    };
  },
};
