import "server-only";

import { z } from "zod";

import { handValue, rankOf } from "@shared/cards.mjs";
import type { RoundView, StatefulEngine, StatefulStep } from "./types";

/**
 * Blackjack — six decks, dealer stands on all 17s, 3:2 on a natural.
 *
 * ============================================================================
 * THE RULE SET IS THE HOUSE EDGE. EVERY LINE OF IT.
 * ============================================================================
 *
 * Blackjack's ~0.5% edge is the sum of a dozen small rules, and changing any
 * one of them moves it by more than the whole edge:
 *
 *   6:5 on a natural instead of 3:2      +1.39%   (the single worst change)
 *   dealer hits soft 17                  +0.22%
 *   no double after split                +0.14%
 *   no late surrender                    +0.08%
 *   8 decks instead of 6                 +0.02%
 *
 * So this file implements: 6 decks, S17, 3:2 naturals, double on any two,
 * double after split, late surrender, split to four hands, split aces get one
 * card each. Anyone changing one of these is changing the advertised edge and
 * should change the tile too.
 *
 * ============================================================================
 * THE SHOE IS SHUFFLED ONCE, AT `start`.
 * ============================================================================
 *
 * All 312 cards are ordered before the first card is dealt, from a seed the
 * player already holds the hash of. The dealer's hole card is therefore fixed
 * before the player decides to hit — which is the whole claim, and it would be
 * false if cards were drawn on demand.
 */

const DECKS = 6;
const SHOE = DECKS * 52;

const startInput = z.object({});

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("hit") }),
  z.object({ action: z.literal("stand") }),
  z.object({ action: z.literal("double") }),
  z.object({ action: z.literal("split") }),
  z.object({ action: z.literal("surrender") }),
  z.object({ action: z.literal("insurance"), take: z.boolean() }),
]);

export type BlackjackStart = z.infer<typeof startInput>;
export type BlackjackAction = z.infer<typeof actionInput>;

type Hand = {
  cards: number[];
  stake: number;
  doubled: boolean;
  stood: boolean;
  surrendered: boolean;
  /** Split aces are dealt exactly one card and may not be hit again. */
  fromSplitAce: boolean;
};

type BlackjackState = {
  /** Shoe order as card values 0..51, already flattened from the 6-deck shuffle. */
  shoe: number[];
  /** Index of the next card to deal. */
  next: number;

  dealer: number[];
  hands: Hand[];
  active: number;

  baseStake: number;
  insurance: number;

  // dealing | insurance | player | dealer | done
  phase: "insurance" | "player" | "done";
  done: boolean;
};

const draw = (state: BlackjackState): number => state.shoe[state.next++];

const isTen = (card: number) => rankOf(card) >= 8 && rankOf(card) <= 11;
const isAce = (card: number) => rankOf(card) === 12;

/* -------------------------------------------------------------------------- */
/* Settlement                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Plays the dealer out and works out what every hand is owed.
 *
 * Returns credits RETURNED (stake included), so a push returns the stake and a
 * loss returns zero — the same convention as roulette and sic bo.
 */
function settle(state: BlackjackState): { totalStake: number; totalReturn: number; detail: Record<string, unknown> } {
  // The dealer only draws if at least one hand can still be beaten. Drawing
  // against a table that has entirely busted or surrendered is a cosmetic
  // difference in most games, but it burns cards from a shoe the player can
  // verify, so it stays faithful: no live hands, no dealer cards.
  const live = state.hands.some((hand) => !hand.surrendered && !handValue(hand.cards).busted);

  if (live) {
    while (handValue(state.dealer).total < 17) {
      state.dealer.push(draw(state));
    }
  }

  const dealerValue = handValue(state.dealer);
  const dealerBlackjack = dealerValue.blackjack;

  let totalStake = state.insurance;
  let totalReturn = 0;

  // Insurance is a separate bet on the dealer's hole card and settles first.
  // It pays 2:1, which returns 3x the insurance stake.
  if (state.insurance > 0 && dealerBlackjack) {
    totalReturn += state.insurance * 3;
  }

  const hands = state.hands.map((hand) => {
    totalStake += hand.stake;

    const value = handValue(hand.cards);

    if (hand.surrendered) {
      // Late surrender returns half the stake.
      const back = Math.floor(hand.stake / 2);
      totalReturn += back;
      return { cards: hand.cards, total: value.total, outcome: "surrender", returned: back };
    }

    if (value.busted) {
      return { cards: hand.cards, total: value.total, outcome: "bust", returned: 0 };
    }

    // A natural only counts on the original two cards, never on a split hand
    // that happens to make 21 — that is a 21, and it pays even money.
    const natural = value.blackjack && state.hands.length === 1;

    if (natural && !dealerBlackjack) {
      const back = Math.floor(hand.stake * 2.5);
      totalReturn += back;
      return { cards: hand.cards, total: 21, outcome: "blackjack", returned: back };
    }

    if (dealerBlackjack) {
      if (natural) {
        totalReturn += hand.stake;
        return { cards: hand.cards, total: value.total, outcome: "push", returned: hand.stake };
      }
      return { cards: hand.cards, total: value.total, outcome: "lose", returned: 0 };
    }

    if (dealerValue.busted || value.total > dealerValue.total) {
      totalReturn += hand.stake * 2;
      return { cards: hand.cards, total: value.total, outcome: "win", returned: hand.stake * 2 };
    }

    if (value.total === dealerValue.total) {
      totalReturn += hand.stake;
      return { cards: hand.cards, total: value.total, outcome: "push", returned: hand.stake };
    }

    return { cards: hand.cards, total: value.total, outcome: "lose", returned: 0 };
  });

  return {
    totalStake,
    totalReturn,
    detail: {
      dealer: state.dealer,
      dealerTotal: dealerValue.total,
      dealerBlackjack,
      dealerBusted: dealerValue.busted,
      hands,
      insurance: state.insurance,
      insuranceWon: state.insurance > 0 && dealerBlackjack,
    },
  };
}

function finish(state: BlackjackState): StatefulStep {
  const { totalStake, totalReturn, detail } = settle(state);
  const next: BlackjackState = { ...state, phase: "done", done: true };

  return {
    state: next as unknown as Record<string, unknown>,
    settled: {
      multiplier: totalStake > 0 ? totalReturn / totalStake : 0,
      detail: { ...detail, totalStake, totalReturn },
    },
  };
}

/**
 * Moves to the next hand that still needs a decision, settling the round if
 * there are none. Split hands are played left to right.
 */
function advance(state: BlackjackState): StatefulStep {
  for (let i = state.active; i < state.hands.length; i += 1) {
    const hand = state.hands[i];
    const value = handValue(hand.cards);

    if (hand.stood || hand.surrendered || hand.doubled || value.busted) continue;

    // A split ace gets exactly one card and stands automatically. Letting it be
    // hit is the single most commonly wrong rule in hobby blackjack, and it is
    // worth about 0.19% to the player.
    if (hand.fromSplitAce && hand.cards.length >= 2) continue;

    // 21 needs no decision.
    if (value.total === 21) continue;

    return { state: { ...state, active: i } as unknown as Record<string, unknown> };
  }

  return finish(state);
}

/* -------------------------------------------------------------------------- */
/* Engine                                                                      */
/* -------------------------------------------------------------------------- */

export const blackjackEngine: StatefulEngine<BlackjackStart, BlackjackAction> = {
  key: "blackjack",
  stateful: true,

  parseStart: (raw) => startInput.parse(raw ?? {}),
  parseAction: (raw) => actionInput.parse(raw),

  start(_input, rng, ctx): StatefulStep {
    // One shuffle of the whole shoe. `% 52` maps the 312 positions onto card
    // values, so each rank/suit appears exactly six times.
    const shoe = rng.shuffle(SHOE).map((index) => index % 52);

    const state: BlackjackState = {
      shoe,
      next: 0,
      dealer: [],
      hands: [
        {
          cards: [],
          stake: ctx.stake,
          doubled: false,
          stood: false,
          surrendered: false,
          fromSplitAce: false,
        },
      ],
      active: 0,
      baseStake: ctx.stake,
      insurance: 0,
      phase: "player",
      done: false,
    };

    // Deal in the real order: player, dealer, player, dealer.
    state.hands[0].cards.push(draw(state));
    state.dealer.push(draw(state));
    state.hands[0].cards.push(draw(state));
    state.dealer.push(draw(state));

    const upcard = state.dealer[0];

    // An ace up means insurance is offered before anything else happens.
    if (isAce(upcard)) {
      return { state: { ...state, phase: "insurance" } as unknown as Record<string, unknown> };
    }

    // With a ten up the dealer peeks silently. The player is never told the
    // result of the peek — only that the round ended, if it did.
    if (isTen(upcard) && handValue(state.dealer).blackjack) {
      return finish(state);
    }

    if (handValue(state.hands[0].cards).blackjack) {
      return finish(state);
    }

    return { state: state as unknown as Record<string, unknown> };
  },

  act(raw, action, _ctx): StatefulStep {
    const state = structuredClone(raw) as unknown as BlackjackState;

    if (state.done) throw new Error("round already settled");

    if (state.phase === "insurance") {
      if (action.action !== "insurance") throw new Error("insurance decision required");

      // Capped at half the base stake, which is what makes it an exactly
      // break-even bet when the dealer's hole card is a ten.
      state.insurance = action.take ? Math.floor(state.baseStake / 2) : 0;
      state.phase = "player";

      const step: StatefulStep = handValue(state.dealer).blackjack
        ? finish(state)
        : handValue(state.hands[0].cards).blackjack
          ? finish(state)
          : { state: state as unknown as Record<string, unknown> };

      // The extra chips only leave the balance if insurance was actually taken.
      return state.insurance > 0 ? { ...step, stakeDelta: state.insurance } : step;
    }

    if (action.action === "insurance") throw new Error("insurance is not on offer");

    const hand = state.hands[state.active];
    if (!hand) throw new Error("no active hand");

    switch (action.action) {
      case "hit": {
        hand.cards.push(draw(state));
        const value = handValue(hand.cards);
        if (value.busted || value.total === 21) {
          hand.stood = true;
          state.active += 1;
          return advance(state);
        }
        return { state: state as unknown as Record<string, unknown> };
      }

      case "stand": {
        hand.stood = true;
        state.active += 1;
        return advance(state);
      }

      case "double": {
        // Doubling is only legal on the first two cards of a hand.
        if (hand.cards.length !== 2) throw new Error("can only double on two cards");
        if (hand.fromSplitAce) throw new Error("cannot double a split ace");

        const extra = hand.stake;
        hand.stake += extra;
        hand.doubled = true;
        hand.cards.push(draw(state));

        state.active += 1;
        const step = advance(state);
        return { ...step, stakeDelta: extra };
      }

      case "split": {
        if (hand.cards.length !== 2) throw new Error("can only split two cards");
        // Split by RANK, not by value — a King and a Queen are both worth ten
        // but are not a pair, and splitting them is not a legal move anywhere.
        if (rankOf(hand.cards[0]) !== rankOf(hand.cards[1])) throw new Error("not a pair");
        if (state.hands.length >= 4) throw new Error("split limit reached");

        const splittingAces = isAce(hand.cards[0]);
        const moved = hand.cards.pop()!;
        const extra = hand.stake;

        hand.fromSplitAce = splittingAces;
        hand.cards.push(draw(state));

        const newHand: Hand = {
          cards: [moved, draw(state)],
          stake: extra,
          doubled: false,
          stood: false,
          surrendered: false,
          fromSplitAce: splittingAces,
        };

        state.hands.splice(state.active + 1, 0, newHand);

        const step = advance(state);
        return { ...step, stakeDelta: extra };
      }

      case "surrender": {
        // LATE surrender: only on the opening two cards, and only on the
        // original hand. Allowing it after a split is a rule variant worth
        // another 0.07% and is not what the tile advertises.
        if (hand.cards.length !== 2) throw new Error("can only surrender on two cards");
        if (state.hands.length > 1) throw new Error("cannot surrender a split hand");

        hand.surrendered = true;
        return finish(state);
      }
    }
  },

  redact(raw): RoundView {
    const state = raw as unknown as BlackjackState;

    return {
      done: state.done,
      state: {
        // THE SHOE NEVER LEAVES THE SERVER while the round is live. It holds
        // every card still to come; sending it would turn the game into a
        // solved puzzle. It is not sent afterwards either — the round detail
        // carries the cards that were actually dealt, which is what a player
        // needs to verify, and the unused tail of the shoe is reproducible from
        // the revealed seed anyway.
        dealer:
          state.done || state.phase === "done"
            ? state.dealer
            : // Hole card hidden: only the upcard is shown.
              [state.dealer[0]],
        dealerTotal:
          state.done || state.phase === "done"
            ? handValue(state.dealer).total
            : handValue([state.dealer[0]]).total,
        holeHidden: !state.done,
        hands: state.hands.map((hand) => {
          const value = handValue(hand.cards);
          return {
            cards: hand.cards,
            total: value.total,
            soft: value.soft,
            busted: value.busted,
            blackjack: value.blackjack,
            stake: hand.stake,
            doubled: hand.doubled,
            stood: hand.stood,
            surrendered: hand.surrendered,
          };
        }),
        active: state.active,
        phase: state.phase,
        insurance: state.insurance,
        // What the UI is allowed to enable. Computed here so the buttons and the
        // engine can never disagree about what is legal.
        can: legalActions(state),
      },
    };
  },
};

function legalActions(state: BlackjackState) {
  if (state.done) return { hit: false, stand: false, double: false, split: false, surrender: false, insurance: false };
  if (state.phase === "insurance")
    return { hit: false, stand: false, double: false, split: false, surrender: false, insurance: true };

  const hand = state.hands[state.active];
  if (!hand) return { hit: false, stand: false, double: false, split: false, surrender: false, insurance: false };

  const twoCards = hand.cards.length === 2;

  return {
    hit: !hand.fromSplitAce || hand.cards.length < 2,
    stand: true,
    double: twoCards && !hand.fromSplitAce,
    split:
      twoCards &&
      rankOf(hand.cards[0]) === rankOf(hand.cards[1]) &&
      state.hands.length < 4,
    surrender: twoCards && state.hands.length === 1,
    insurance: false,
  };
}
