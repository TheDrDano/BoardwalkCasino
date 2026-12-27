import "server-only";

import { z } from "zod";

import { rankOf } from "@shared/cards.mjs";
import type { RoundView, StatefulEngine, StatefulStep } from "./types";

/**
 * Hi-Lo.
 *
 * A card is shown. Guess whether the next one is higher-or-equal or
 * lower-or-equal, and the multiplier compounds with every correct call until
 * you bank it or get one wrong.
 *
 * ============================================================================
 * THE ODDS ARE COMPUTED FROM THE CARDS ACTUALLY LEFT IN THE DECK.
 * ============================================================================
 *
 * Most implementations price each guess as if drawing from a fresh 52 every
 * time. That is simpler and it is wrong: cards are dealt without replacement,
 * so after four kings are gone, "higher than a queen" is a materially different
 * bet than it was on the first card, and pricing it at the fresh-deck rate
 * overpays the player early and underpays them late.
 *
 * Counting the remaining deck makes the printed percentage exactly true, and it
 * gives the game the one strategic dimension it otherwise lacks — a player who
 * tracks what has gone can find genuinely good spots. That is a feature, and it
 * costs the house nothing because the edge is applied to the true odds.
 */

const startInput = z.object({});

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("guess"), direction: z.enum(["hi", "lo"]) }),
  z.object({ action: z.literal("skip") }),
  z.object({ action: z.literal("cashout") }),
]);

export type HiLoStart = z.infer<typeof startInput>;
export type HiLoAction = z.infer<typeof actionInput>;

type HiLoState = {
  deck: number[];
  next: number;
  current: number;
  multiplier: number;
  history: Array<{ card: number; direction: "hi" | "lo" | "skip"; won: boolean; multiplier: number }>;
  done: boolean;
  busted: boolean;
  houseEdgeBp: number;
};

/** Ranks still in the deck, as counts per rank 0..12. */
function remainingRanks(state: HiLoState): number[] {
  const counts = new Array(13).fill(0);
  for (let i = state.next; i < state.deck.length; i += 1) counts[rankOf(state.deck[i])] += 1;
  return counts;
}

/**
 * The price of each call given what is left.
 *
 * Both calls include equality, so their probabilities sum to more than 1 — the
 * cards of the same rank as the current one win either way. That is the
 * standard rule and it is why neither call is ever priced at exactly evens.
 */
export function hiLoOdds(state: HiLoState): {
  hi: { count: number; chance: number; multiplier: number };
  lo: { count: number; chance: number; multiplier: number };
  remaining: number;
} {
  const counts = remainingRanks(state);
  const remaining = counts.reduce((sum, count) => sum + count, 0);
  const currentRank = rankOf(state.current);

  let hiCount = 0;
  let loCount = 0;
  for (let rank = 0; rank < 13; rank += 1) {
    if (rank >= currentRank) hiCount += counts[rank];
    if (rank <= currentRank) loCount += counts[rank];
  }

  // FOUR DECIMALS, for the reason spelled out in ride-the-bus.ts: truncating
  // to 2dp is a hidden extra edge that falls hardest on the safest calls, which
  // are exactly the calls a careful player makes every time.
  const price = (count: number) => {
    if (count === 0 || remaining === 0) return 0;
    const fair = remaining / count;
    return Math.floor(fair * (1 - state.houseEdgeBp / 10_000) * 10_000) / 10_000;
  };

  return {
    hi: { count: hiCount, chance: remaining ? hiCount / remaining : 0, multiplier: price(hiCount) },
    lo: { count: loCount, chance: remaining ? loCount / remaining : 0, multiplier: price(loCount) },
    remaining,
  };
}

const hasGuessed = (state: HiLoState) => state.history.some((entry) => entry.direction !== "skip");
/** The last card can't be skipped: a round with no cards left could never be finished. */
const canSkip = (state: HiLoState) => state.next < state.deck.length - 1;

export const hiloEngine: StatefulEngine<HiLoStart, HiLoAction> = {
  key: "hilo",
  stateful: true,

  parseStart: (raw) => startInput.parse(raw ?? {}),
  parseAction: (raw) => actionInput.parse(raw),

  start(_input, rng, ctx): StatefulStep {
    const deck = rng.shuffle(52);

    const state: HiLoState = {
      deck,
      next: 1,
      current: deck[0],
      multiplier: 1,
      history: [],
      done: false,
      busted: false,
      houseEdgeBp: ctx.houseEdgeBp,
    };

    return { state: state as unknown as Record<string, unknown> };
  },

  act(raw, action, _ctx): StatefulStep {
    const state = structuredClone(raw) as unknown as HiLoState;

    if (state.done) throw new Error("round already settled");

    if (action.action === "cashout") {
      // Skips don't count. Skipping once and cashing out at 1.00x would add the full stake to
      // your turnover for no risk, and turnover is what levels and draw tickets come from.
      if (!hasGuessed(state)) throw new Error("Make a guess before you cash out.");

      const multiplier = Math.floor(state.multiplier * 100) / 100;
      return {
        state: { ...state, done: true } as unknown as Record<string, unknown>,
        settled: {
          multiplier,
          detail: {
            multiplier,
            steps: state.history.length,
            history: state.history,
            finalCard: state.current,
            busted: false,
          },
        },
      };
    }

    if (action.action === "skip") {
      // Skipping burns a card without staking anything on it. It is free, and
      // it has to be: charging for it would make "I don't like this card" a bet
      // the player never agreed to.
      if (!canSkip(state)) throw new Error("That is the last card. Make a guess on it.");

      const drawn = state.deck[state.next];
      state.history.push({ card: drawn, direction: "skip", won: true, multiplier: state.multiplier });
      state.current = drawn;
      state.next += 1;

      return { state: state as unknown as Record<string, unknown> };
    }

    const odds = hiLoOdds(state);
    const price = action.direction === "hi" ? odds.hi.multiplier : odds.lo.multiplier;

    // A call with no cards left to win it cannot be priced, so it cannot be
    // offered. The UI disables it; this is the server-side half of the same
    // rule, because a disabled button is a suggestion.
    if (price <= 0) throw new Error("that call has no winning cards left");

    const drawn = state.deck[state.next];
    state.next += 1;

    const drawnRank = rankOf(drawn);
    const currentRank = rankOf(state.current);

    const won =
      action.direction === "hi" ? drawnRank >= currentRank : drawnRank <= currentRank;

    state.current = drawn;

    if (!won) {
      state.history.push({ card: drawn, direction: action.direction, won: false, multiplier: 0 });
      return {
        state: { ...state, done: true, busted: true, multiplier: 0 } as unknown as Record<string, unknown>,
        settled: {
          multiplier: 0,
          detail: {
            multiplier: 0,
            steps: state.history.length - 1,
            history: state.history,
            finalCard: drawn,
            busted: true,
          },
        },
      };
    }

    state.multiplier *= price;
    state.history.push({
      card: drawn,
      direction: action.direction,
      won: true,
      multiplier: Math.floor(state.multiplier * 100) / 100,
    });

    // The deck runs out at 52 cards. Rather than reshuffling mid-round — which
    // would invalidate the counting the whole design rests on — the round banks
    // itself at whatever it has reached.
    if (state.next >= state.deck.length) {
      const multiplier = Math.floor(state.multiplier * 100) / 100;
      return {
        state: { ...state, done: true } as unknown as Record<string, unknown>,
        settled: {
          multiplier,
          detail: {
            multiplier,
            steps: state.history.length,
            history: state.history,
            finalCard: drawn,
            busted: false,
            deckExhausted: true,
          },
        },
      };
    }

    return { state: state as unknown as Record<string, unknown> };
  },

  redact(raw): RoundView {
    const state = raw as unknown as HiLoState;
    const odds = hiLoOdds(state);

    return {
      done: state.done,
      cashout: hasGuessed(state) && !state.done ? Math.floor(state.multiplier * 100) / 100 : undefined,
      state: {
        current: state.current,
        multiplier: Math.floor(state.multiplier * 100) / 100,
        history: state.history,
        busted: state.busted,
        // The odds are public — the whole point is that the player can count.
        // What stays hidden is `deck`, which is the ORDER of what remains.
        odds,
        canSkip: canSkip(state),
      },
    };
  },
};
