import "server-only";

import { z } from "zod";

import { rankOf, suitOf } from "@shared/cards.mjs";
import type { RoundView, StatefulEngine, StatefulStep } from "./types";

/**
 * Ride the Bus.
 *
 * Four questions, each harder than the last, each compounding the multiplier:
 *
 *   1. Red or black?
 *   2. Higher or lower than the first card?
 *   3. Inside or outside the first two?
 *   4. Which suit?
 *
 * Bank after any correct answer, or push on for the next one. One wrong answer
 * ends the round and the whole ladder with it.
 *
 * ============================================================================
 * EVERY STAGE IS PRICED FROM THE CARDS ACTUALLY LEFT IN THE DECK.
 * ============================================================================
 *
 * The tempting shortcut is to hardcode the odds — 2x for the colour, 4x for the
 * suit, something-ish for the middle two. That is wrong in a way players notice:
 * after a red card comes out, black is genuinely more likely, and "higher than a
 * two" is nearly a certainty while "higher than a king" is nearly hopeless. A
 * fixed 2x on stage two would be a large edge on one card and a large LOSS to
 * the house on another.
 *
 * Counting the remaining deck makes every printed percentage exactly true, and
 * it gives the game the same real strategic dimension Hi-Lo has: the ladder is
 * not four coin flips, it is four decisions with visible odds.
 *
 * EQUAL RANKS LOSE on stages two and three. That is the standard rule and it is
 * where the house edge on those stages actually comes from — a version where
 * ties push would be close to break-even before the multiplier is applied.
 */

const STAGES = ["colour", "highlow", "inout", "suit"] as const;
export type Stage = (typeof STAGES)[number];

const startInput = z.object({});

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("colour"), pick: z.enum(["red", "black"]) }),
  z.object({ action: z.literal("highlow"), pick: z.enum(["higher", "lower"]) }),
  z.object({ action: z.literal("inout"), pick: z.enum(["inside", "outside"]) }),
  z.object({ action: z.literal("suit"), pick: z.number().int().min(0).max(3) }),
  z.object({ action: z.literal("cashout") }),
]);

export type RideStart = z.infer<typeof startInput>;
export type RideAction = z.infer<typeof actionInput>;

type RideState = {
  deck: number[];
  next: number;
  /** Cards turned so far, in order. */
  drawn: number[];
  stage: number;
  multiplier: number;
  history: Array<{ stage: Stage; pick: string; card: number; won: boolean; multiplier: number }>;
  done: boolean;
  busted: boolean;
  houseEdgeBp: number;
};

/** Cards still face down. */
function remaining(state: RideState): number[] {
  return state.deck.slice(state.next);
}

/**
 * Prices one option from the cards actually left.
 *
 * ==========================================================================
 * ROUNDED TO FOUR DECIMALS, NOT TWO — AND THE DIFFERENCE IS 3% OF THE GAME.
 * ==========================================================================
 *
 * This truncated to 2dp originally, matching how a multiplier is displayed.
 * Truncation always favours the house, and it hurts MOST where the multiplier
 * is smallest: losing a hundredth off 1.03x is a 1% haircut, off 4.00x it is
 * 0.25%.
 *
 * A player who takes the safest side every time is choosing the lowest
 * multiplier every time — so they ate the worst of that rounding on all four
 * rungs. The harness measured the result: 92.6% return on a ladder whose four
 * 1% stages should compound to ~96%. The safe line was carrying a hidden
 * extra 3.4% edge that appears nowhere in the rules.
 *
 * Four decimals makes the truncation negligible. The UI still shows 2dp; the
 * precision only has to exist where the payout is computed.
 */
function price(count: number, total: number, houseEdgeBp: number): number {
  if (count <= 0 || total <= 0) return 0;
  return Math.floor((total / count) * (1 - houseEdgeBp / 10_000) * 10_000) / 10_000;
}

/**
 * The two options on the current stage, with their true odds.
 *
 * Exported because the board renders these directly — the player sees the same
 * counts the engine is pricing from.
 */
export function stageOdds(state: RideState) {
  const left = remaining(state);
  const total = left.length;
  const edge = state.houseEdgeBp;

  switch (STAGES[state.stage]) {
    case "colour": {
      // Suits 1 (hearts) and 2 (diamonds) are the red ones.
      const red = left.filter((c) => suitOf(c) === 1 || suitOf(c) === 2).length;
      return {
        stage: "colour" as Stage,
        total,
        options: [
          { key: "red", count: red, multiplier: price(red, total, edge) },
          { key: "black", count: total - red, multiplier: price(total - red, total, edge) },
        ],
      };
    }

    case "highlow": {
      const first = rankOf(state.drawn[0]);
      const higher = left.filter((c) => rankOf(c) > first).length;
      const lower = left.filter((c) => rankOf(c) < first).length;
      return {
        stage: "highlow" as Stage,
        total,
        options: [
          { key: "higher", count: higher, multiplier: price(higher, total, edge) },
          { key: "lower", count: lower, multiplier: price(lower, total, edge) },
        ],
      };
    }

    case "inout": {
      const a = rankOf(state.drawn[0]);
      const b = rankOf(state.drawn[1]);
      const low = Math.min(a, b);
      const high = Math.max(a, b);

      // Strictly between, and strictly outside. A card equal to either end
      // loses both ways — which is also why a pair on the first two cards makes
      // "inside" impossible, handled below.
      const inside = left.filter((c) => rankOf(c) > low && rankOf(c) < high).length;
      const outside = left.filter((c) => rankOf(c) < low || rankOf(c) > high).length;

      return {
        stage: "inout" as Stage,
        total,
        options: [
          { key: "inside", count: inside, multiplier: price(inside, total, edge) },
          { key: "outside", count: outside, multiplier: price(outside, total, edge) },
        ],
      };
    }

    case "suit": {
      return {
        stage: "suit" as Stage,
        total,
        options: [0, 1, 2, 3].map((suit) => {
          const count = left.filter((c) => suitOf(c) === suit).length;
          return { key: String(suit), count, multiplier: price(count, total, edge) };
        }),
      };
    }
  }
}

function settle(state: RideState, won: boolean): StatefulStep {
  const multiplier = won ? Math.floor(state.multiplier * 100) / 100 : 0;

  return {
    state: { ...state, done: true, busted: !won } as unknown as Record<string, unknown>,
    settled: {
      multiplier,
      detail: {
        multiplier,
        stage: state.stage,
        stagesCleared: state.history.filter((h) => h.won).length,
        drawn: state.drawn,
        history: state.history,
        busted: !won,
      },
    },
  };
}

export const rideTheBusEngine: StatefulEngine<RideStart, RideAction> = {
  key: "ride-the-bus",
  stateful: true,

  parseStart: (raw) => startInput.parse(raw ?? {}),
  parseAction: (raw) => actionInput.parse(raw),

  start(_input, rng, ctx): StatefulStep {
    // One shuffle for the whole ladder, fixed before the first question — so
    // every card the player is about to be asked about was already decided.
    const state: RideState = {
      deck: rng.shuffle(52),
      next: 0,
      drawn: [],
      stage: 0,
      multiplier: 1,
      history: [],
      done: false,
      busted: false,
      houseEdgeBp: ctx.houseEdgeBp,
    };

    return { state: state as unknown as Record<string, unknown> };
  },

  act(raw, action, _ctx): StatefulStep {
    const state = structuredClone(raw) as unknown as RideState;

    if (state.done) throw new Error("round already settled");

    if (action.action === "cashout") {
      if (state.history.length === 0) throw new Error("answer something first");
      return settle(state, true);
    }

    const expected = STAGES[state.stage];
    if (action.action !== expected) throw new Error(`this stage is ${expected}`);

    const odds = stageOdds(state);
    const pick = action.action === "suit" ? String(action.pick) : action.pick;
    const option = odds.options.find((o) => o.key === pick);

    if (!option) throw new Error("that is not an answer to this stage");

    // A ZERO-COUNT ANSWER IS ALLOWED, AND SIMPLY LOSES.
    //
    // These used to be refused: if no card left can satisfy the answer, it
    // cannot win, so offering it looked like offering a trap. But the button
    // shows the exact count next to it, so choosing it is an informed decision,
    // and refusing it takes a choice away to protect someone from arithmetic
    // that is printed on the screen. It resolves like any other answer — the
    // check below simply cannot come out true.

    const card = state.deck[state.next];
    state.next += 1;
    state.drawn.push(card);

    let won: boolean;
    switch (expected) {
      case "colour": {
        const isRed = suitOf(card) === 1 || suitOf(card) === 2;
        won = pick === (isRed ? "red" : "black");
        break;
      }
      case "highlow": {
        const first = rankOf(state.drawn[0]);
        // EQUAL LOSES.
        won = pick === "higher" ? rankOf(card) > first : rankOf(card) < first;
        break;
      }
      case "inout": {
        const low = Math.min(rankOf(state.drawn[0]), rankOf(state.drawn[1]));
        const high = Math.max(rankOf(state.drawn[0]), rankOf(state.drawn[1]));
        const r = rankOf(card);
        // Equal to either end loses both ways.
        won = pick === "inside" ? r > low && r < high : r < low || r > high;
        break;
      }
      case "suit":
        won = suitOf(card) === Number(pick);
        break;
    }

    if (!won) {
      state.history.push({ stage: expected, pick, card, won: false, multiplier: 0 });
      return settle(state, false);
    }

    state.multiplier *= option.multiplier;
    state.stage += 1;
    state.history.push({
      stage: expected,
      pick,
      card,
      won: true,
      multiplier: Math.floor(state.multiplier * 100) / 100,
    });

    // Cleared all four: the ladder is finished and banks itself. There is
    // nothing left to ask.
    if (state.stage >= STAGES.length) return settle(state, true);

    return { state: state as unknown as Record<string, unknown> };
  },

  redact(raw): RoundView {
    const state = raw as unknown as RideState;

    return {
      done: state.done,
      cashout:
        state.history.length > 0 && !state.done
          ? Math.floor(state.multiplier * 100) / 100
          : undefined,
      state: {
        drawn: state.drawn,
        stage: state.stage,
        stageName: STAGES[state.stage] ?? null,
        multiplier: Math.floor(state.multiplier * 100) / 100,
        history: state.history,
        busted: state.busted,
        // The odds are public — the counts are the whole point of the game.
        // `deck` is NOT: it holds the order of what is still to come.
        odds: state.done ? null : stageOdds(state),
      },
    };
  },
};
