import "server-only";

import { z } from "zod";

import { videoPokerCategory } from "@shared/cards.mjs";
import { PAYTABLE } from "@shared/video-poker.mjs";
import type { RoundView, StatefulEngine, StatefulStep } from "./types";

/**
 * Jacks or Better — the 9/6 paytable.
 *
 * "9/6" names the two numbers that matter: nine for a full house, six for a
 * flush. That single pair of values is the difference between a 99.54% return
 * and the 8/5 machines at 97.3%, on a game that is otherwise identical down to
 * the artwork. It is the reason 9/6 is worth saying out loud.
 *
 * ============================================================================
 * THE DRAW CARDS ARE DEALT FROM THE SAME SHUFFLE AS THE FIRST FIVE.
 * ============================================================================
 *
 * Positions 5-9 of the shuffled deck are the replacements, fixed before the
 * player chooses what to hold. A machine that picked the draw AFTER seeing the
 * holds could give you exactly the card you didn't need, forever, and no amount
 * of watching it would prove anything.
 */

const startInput = z.object({});

const actionInput = z.object({
  action: z.literal("draw"),
  /** Which of the five dealt cards to keep. */
  hold: z.tuple([z.boolean(), z.boolean(), z.boolean(), z.boolean(), z.boolean()]),
});

export type VideoPokerStart = z.infer<typeof startInput>;
export type VideoPokerAction = z.infer<typeof actionInput>;

type VideoPokerState = {
  deck: number[];
  hand: number[];
  drawn: boolean;
  done: boolean;
};

export const videoPokerEngine: StatefulEngine<VideoPokerStart, VideoPokerAction> = {
  key: "video-poker",
  stateful: true,

  parseStart: (raw) => startInput.parse(raw ?? {}),
  parseAction: (raw) => actionInput.parse(raw),

  start(_input, rng): StatefulStep {
    const deck = rng.shuffle(52);

    const state: VideoPokerState = {
      deck,
      hand: deck.slice(0, 5),
      drawn: false,
      done: false,
    };

    return { state: state as unknown as Record<string, unknown> };
  },

  act(raw, action, _ctx): StatefulStep {
    const state = structuredClone(raw) as unknown as VideoPokerState;

    if (state.done || state.drawn) throw new Error("round already settled");

    const dealt = [...state.hand];
    const finalHand = [...state.hand];

    // Replacements come off the top of the remaining deck in position order, so
    // discarding cards 1 and 4 takes deck[5] and deck[6] — not deck[6] and
    // deck[9]. The verifier reproduces that exactly.
    let nextCard = 5;
    const replaced: number[] = [];

    for (let i = 0; i < 5; i += 1) {
      if (!action.hold[i]) {
        finalHand[i] = state.deck[nextCard];
        nextCard += 1;
        replaced.push(i);
      }
    }

    const category = videoPokerCategory(finalHand);
    const row = PAYTABLE.find((entry) => entry.key === category);
    const multiplier = row?.pays ?? 0;

    return {
      state: { ...state, hand: finalHand, drawn: true, done: true } as unknown as Record<string, unknown>,
      settled: {
        multiplier,
        detail: {
          dealt,
          hand: finalHand,
          held: action.hold,
          replaced,
          category,
          categoryLabel: row?.label ?? "No win",
          multiplier,
        },
      },
    };
  },

  redact(raw): RoundView {
    const state = raw as unknown as VideoPokerState;

    return {
      done: state.done,
      state: {
        hand: state.hand,
        drawn: state.drawn,
        // `deck` is withheld. The next five cards are sitting in it, and a
        // player who could read them would hold perfectly every time.
      },
    };
  },
};
