import "server-only";

import { z } from "zod";

import type { RoundView, StatefulEngine, StatefulStep } from "./types";

/**
 * Mines.
 *
 * A 5×5 grid with a chosen number of hidden bombs. Every safe tile raises the
 * multiplier; the player banks whenever they like, or loses everything the
 * moment they hit a bomb.
 *
 * ============================================================================
 * THE MINES ARE PLACED AT `start`, NOT WHEN A TILE IS CLICKED.
 * ============================================================================
 *
 * Deciding where the bomb is at click time — "did this player win too much
 * lately? then this tile is a bomb" — is the classic rigged implementation, and
 * it is completely invisible from outside. Fixing the layout up front, from a
 * seed whose hash the player already holds, is the only version that can be
 * verified after the fact. It also means the layout is revealed in full when
 * the round ends, so a player can check that the bombs were where the seed says
 * they were.
 */

export const TILES = 25;

const startInput = z.object({
  mines: z.number().int().min(1).max(24),
});

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reveal"), tile: z.number().int().min(0).max(TILES - 1) }),
  z.object({ action: z.literal("cashout") }),
]);

export type MinesStart = z.infer<typeof startInput>;
export type MinesAction = z.infer<typeof actionInput>;

type MinesState = {
  mines: number;
  /** The full layout. Redacted from the client until the round ends. */
  minePositions: number[];
  revealed: number[];
  done: boolean;
  busted: boolean;
  houseEdgeBp: number;
};

/** n choose k, computed multiplicatively so it never overflows for n <= 25. */
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 0; i < k; i += 1) result = (result * (n - i)) / (i + 1);
  return result;
}

/**
 * The multiplier after `revealed` safe tiles.
 *
 * The chance of surviving k picks on a grid with M mines is
 * C(25-M, k) / C(25, k), so the fair price is its reciprocal. The edge is taken
 * off that once, at the end — applying it per step would compound it, and a
 * 1% edge would become 20% over twenty tiles.
 */
export function minesMultiplier(mines: number, revealed: number, houseEdgeBp: number): number {
  if (revealed === 0) return 1;
  const safe = TILES - mines;
  if (revealed > safe) return 0;

  const fair = choose(TILES, revealed) / choose(safe, revealed);
  return Math.floor(fair * (1 - houseEdgeBp / 10_000) * 100) / 100;
}

/** Every multiplier the round could still reach — the UI shows the ladder. */
export function minesLadder(mines: number, houseEdgeBp: number): number[] {
  const safe = TILES - mines;
  return Array.from({ length: safe }, (_, i) => minesMultiplier(mines, i + 1, houseEdgeBp));
}

export const minesEngine: StatefulEngine<MinesStart, MinesAction> = {
  key: "mines",
  stateful: true,

  parseStart: (raw) => startInput.parse(raw),
  parseAction: (raw) => actionInput.parse(raw),

  start(bet, rng, ctx): StatefulStep {
    const minePositions = rng.pick(TILES, bet.mines);

    const state: MinesState = {
      mines: bet.mines,
      minePositions,
      revealed: [],
      done: false,
      busted: false,
      houseEdgeBp: ctx.houseEdgeBp,
    };

    return { state: state as unknown as Record<string, unknown> };
  },

  act(raw, action, ctx): StatefulStep {
    const state = raw as unknown as MinesState;

    if (state.done) throw new Error("round already settled");

    if (action.action === "cashout") {
      // Cashing out with nothing revealed would be a free round, so it is a
      // no-op the route rejects rather than a 1.00x settlement that still
      // consumes the nonce.
      if (state.revealed.length === 0) throw new Error("nothing to cash out");

      const multiplier = minesMultiplier(state.mines, state.revealed.length, state.houseEdgeBp);
      const next: MinesState = { ...state, done: true };

      return {
        state: next as unknown as Record<string, unknown>,
        settled: {
          multiplier,
          detail: {
            mines: state.mines,
            minePositions: state.minePositions,
            revealed: state.revealed,
            busted: false,
            multiplier,
          },
        },
      };
    }

    if (state.revealed.includes(action.tile)) throw new Error("tile already revealed");

    const hitMine = state.minePositions.includes(action.tile);

    if (hitMine) {
      const next: MinesState = {
        ...state,
        revealed: [...state.revealed, action.tile],
        done: true,
        busted: true,
      };

      return {
        state: next as unknown as Record<string, unknown>,
        settled: {
          multiplier: 0,
          detail: {
            mines: state.mines,
            minePositions: state.minePositions,
            revealed: next.revealed,
            bustTile: action.tile,
            busted: true,
            multiplier: 0,
          },
        },
      };
    }

    const revealed = [...state.revealed, action.tile];
    const safeTiles = TILES - state.mines;

    // Clearing every safe tile settles automatically — there is nothing left to
    // click, and leaving the round open would strand the stake.
    if (revealed.length === safeTiles) {
      const multiplier = minesMultiplier(state.mines, revealed.length, state.houseEdgeBp);
      return {
        state: { ...state, revealed, done: true } as unknown as Record<string, unknown>,
        settled: {
          multiplier,
          detail: {
            mines: state.mines,
            minePositions: state.minePositions,
            revealed,
            busted: false,
            perfect: true,
            multiplier,
          },
        },
      };
    }

    return { state: { ...state, revealed } as unknown as Record<string, unknown> };
  },

  redact(raw): RoundView {
    const state = raw as unknown as MinesState;

    return {
      done: state.done,
      cashout:
        state.revealed.length > 0 && !state.done
          ? minesMultiplier(state.mines, state.revealed.length, state.houseEdgeBp)
          : undefined,
      state: {
        mines: state.mines,
        revealed: state.revealed,
        busted: state.busted,
        // THE LAYOUT IS ONLY EVER SENT ONCE THE ROUND IS OVER. Leaking it while
        // the round is live turns the game into a map with a click counter.
        minePositions: state.done ? state.minePositions : undefined,
        ladder: minesLadder(state.mines, state.houseEdgeBp),
        next: minesMultiplier(state.mines, state.revealed.length + 1, state.houseEdgeBp),
      },
    };
  },
};
