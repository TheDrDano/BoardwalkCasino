import "server-only";

import { z } from "zod";

import * as fair from "@shared/fair.mjs";
import type { RoundView, StatefulEngine, StatefulStep } from "./types";

/**
 * Coin Flip — with a streak.
 *
 * A single flip at 1.98x would be the most boring game here. What makes it work
 * is letting it ride: every correct call compounds, and the player decides when
 * to stop. Six in a row is 60x, and the reason almost nobody banks it is the
 * same reason the game is fun.
 *
 * ============================================================================
 * ONE NONCE, MANY FLIPS.
 * ============================================================================
 *
 * A streak is ONE bet, so it consumes ONE nonce, and every flip in it comes out
 * of that nonce's byte stream at an increasing offset. The alternative — a
 * nonce per flip — would let a player abandon a streak and restart it to skip
 * an unlucky byte, which is a real, exploitable edge in any game where the
 * player chooses when to stop.
 *
 * The offset is why this engine persists `rng.seeds`: `act` runs on a later
 * request, after the round has been rehydrated from Postgres, and it still has
 * to read the same stream. It is the only solo engine that needs them.
 */

const startInput = z.object({
  side: z.enum(["heads", "tails"]),
});

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("flip"), side: z.enum(["heads", "tails"]) }),
  z.object({ action: z.literal("cashout") }),
]);

export type CoinflipStart = z.infer<typeof startInput>;
export type CoinflipAction = z.infer<typeof actionInput>;

type CoinflipState = {
  /** Held so `act` can continue the same byte stream on a later request. */
  serverSeed: string;
  clientSeed: string;
  nonce: number;

  flips: Array<{ called: "heads" | "tails"; result: "heads" | "tails"; won: boolean; multiplier: number }>;
  multiplier: number;
  done: boolean;
  busted: boolean;
  houseEdgeBp: number;
};

/** A fair coin is 2.00x; the edge makes it 1.98x. */
function stepMultiplier(houseEdgeBp: number): number {
  return Math.floor(2 * (1 - houseEdgeBp / 10_000) * 100) / 100;
}

/**
 * Flip number `index` of this round. Offset into the same nonce's stream.
 */
function flipAt(state: CoinflipState, index: number): "heads" | "tails" {
  // One byte per flip, taken `index` bytes into the stream. `bytes()` walks
  // through as many HMAC blocks as it needs, so a streak longer than 32 flips
  // keeps working without a special case.
  const stream = fair.bytes(state.serverSeed, state.clientSeed, state.nonce, index + 1);
  return stream[index] % 2 === 0 ? "heads" : "tails";
}

function resolveFlip(state: CoinflipState, called: "heads" | "tails"): StatefulStep {
  const result = flipAt(state, state.flips.length);
  const won = result === called;

  if (!won) {
    state.flips.push({ called, result, won: false, multiplier: 0 });
    return {
      state: { ...state, done: true, busted: true, multiplier: 0 } as unknown as Record<string, unknown>,
      settled: {
        multiplier: 0,
        detail: { flips: state.flips, streak: state.flips.length - 1, busted: true, multiplier: 0 },
      },
    };
  }

  state.multiplier = state.multiplier * stepMultiplier(state.houseEdgeBp);
  state.flips.push({
    called,
    result,
    won: true,
    multiplier: Math.floor(state.multiplier * 100) / 100,
  });

  return { state: state as unknown as Record<string, unknown> };
}

export const coinflipEngine: StatefulEngine<CoinflipStart, CoinflipAction> = {
  key: "coinflip",
  stateful: true,

  parseStart: (raw) => startInput.parse(raw),
  parseAction: (raw) => actionInput.parse(raw),

  start(bet, rng, ctx): StatefulStep {
    const state: CoinflipState = {
      serverSeed: rng.seeds.serverSeed,
      clientSeed: rng.seeds.clientSeed,
      nonce: rng.seeds.nonce,
      flips: [],
      multiplier: 1,
      done: false,
      busted: false,
      houseEdgeBp: ctx.houseEdgeBp,
    };

    return resolveFlip(state, bet.side);
  },

  act(raw, action, _ctx): StatefulStep {
    const state = structuredClone(raw) as unknown as CoinflipState;

    if (state.done) throw new Error("round already settled");

    if (action.action === "cashout") {
      const multiplier = Math.floor(state.multiplier * 100) / 100;
      return {
        state: { ...state, done: true } as unknown as Record<string, unknown>,
        settled: {
          multiplier,
          detail: { flips: state.flips, streak: state.flips.length, busted: false, multiplier },
        },
      };
    }

    return resolveFlip(state, action.side);
  },

  redact(raw): RoundView {
    const state = raw as unknown as CoinflipState;

    return {
      done: state.done,
      cashout: !state.done ? Math.floor(state.multiplier * 100) / 100 : undefined,
      state: {
        flips: state.flips,
        multiplier: Math.floor(state.multiplier * 100) / 100,
        next: Math.floor(state.multiplier * stepMultiplier(state.houseEdgeBp) * 100) / 100,
        busted: state.busted,
        streak: state.flips.filter((flip) => flip.won).length,
        // serverSeed is in the stored state and is NOT sent. It would let the
        // player compute every future flip in the streak.
      },
    };
  },
};
