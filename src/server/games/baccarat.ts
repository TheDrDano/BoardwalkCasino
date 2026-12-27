import "server-only";

import { z } from "zod";

import { baccaratValue } from "@shared/cards.mjs";
import type { InstantEngine } from "./types";

/**
 * Baccarat — punto banco.
 *
 * The player makes no decisions at all. Both hands are played out by a fixed
 * table of drawing rules, which is the whole character of the game: you are
 * betting on which of two automata wins.
 *
 * Those rules are transcribed exactly below. They look arbitrary because they
 * ARE arbitrary — they are a historical artefact, not a derivation — so the
 * only way to get them right is to copy them faithfully and say so.
 */

const input = z.object({
  bets: z
    .object({
      player: z.number().int().min(0).default(0),
      banker: z.number().int().min(0).default(0),
      tie: z.number().int().min(0).default(0),
      playerPair: z.number().int().min(0).default(0),
      bankerPair: z.number().int().min(0).default(0),
    })
    .refine(
      (bets) => Object.values(bets).some((amount) => amount > 0),
      "at least one bet is required",
    ),
});

export type BaccaratInput = z.infer<typeof input>;

/**
 * BANKER PAYS 1.95x, NOT 2x, AND THAT IS THE GAME.
 *
 * Banker wins slightly more often than Player because it acts last with more
 * information. The 5% commission on Banker wins is what stops that from being a
 * positive-expectation bet; remove it and Banker becomes strictly better than
 * Player and nobody ever bets Player again.
 *
 * Tie at 9x (8:1) is the standard-but-expensive version — around a 4.8% edge,
 * far worse than either main bet. It stays because sucker bets on the felt are
 * part of what baccarat is, and the tile shows the edge honestly.
 */
const PAYOUTS = {
  player: 2,
  banker: 1.95,
  tie: 9,
  playerPair: 12,
  bankerPair: 12,
} as const;

/** Whether a third card is drawn, given the fixed tableau. */
function bankerDraws(bankerTotal: number, playerThird: number | null): boolean {
  // Player stood, so Banker plays the simple rule.
  if (playerThird === null) return bankerTotal <= 5;

  switch (bankerTotal) {
    case 0:
    case 1:
    case 2:
      return true;
    case 3:
      return playerThird !== 8;
    case 4:
      return playerThird >= 2 && playerThird <= 7;
    case 5:
      return playerThird >= 4 && playerThird <= 7;
    case 6:
      return playerThird === 6 || playerThird === 7;
    default:
      return false; // 7 stands; 8 and 9 are naturals and never get here.
  }
}

export const baccaratEngine: InstantEngine<BaccaratInput> = {
  key: "baccarat",
  stateful: false,

  parse: (raw) => input.parse(raw),
  stakeOf: ({ bets }) => Object.values(bets).reduce((sum, amount) => sum + amount, 0),

  play(bet, rng) {
    // Six cards is the maximum any coup can use. Shuffling a full deck and
    // taking from the front keeps the stream aligned with the verifier whether
    // four cards are used or six.
    const deck = rng.shuffle(52);

    const player = [deck[0], deck[2]];
    const banker = [deck[1], deck[3]];

    let playerTotal = baccaratValue(player);
    let bankerTotal = baccaratValue(banker);

    /** A natural ends the coup before either side can draw. */
    const natural = playerTotal >= 8 || bankerTotal >= 8;

    let playerThirdValue: number | null = null;

    if (!natural) {
      if (playerTotal <= 5) {
        player.push(deck[4]);
        playerTotal = baccaratValue(player);
        playerThirdValue = baccaratValue([player[2]]);
      }

      if (bankerDraws(bankerTotal, playerThirdValue)) {
        // Index 5 whether or not the player drew — the shoe does not skip a
        // card because a hand stood.
        banker.push(deck[5]);
        bankerTotal = baccaratValue(banker);
      }
    }

    const outcome =
      playerTotal > bankerTotal ? "player" : bankerTotal > playerTotal ? "banker" : "tie";

    const playerPair = player[0] % 13 === player[1] % 13;
    const bankerPair = banker[0] % 13 === banker[1] % 13;

    const totalStake =
      bet.bets.player + bet.bets.banker + bet.bets.tie + bet.bets.playerPair + bet.bets.bankerPair;

    let totalReturn = 0;

    if (outcome === "player") totalReturn += Math.floor(bet.bets.player * PAYOUTS.player);
    if (outcome === "banker") totalReturn += Math.floor(bet.bets.banker * PAYOUTS.banker);
    if (outcome === "tie") {
      totalReturn += Math.floor(bet.bets.tie * PAYOUTS.tie);
      // A TIE PUSHES the main bets rather than losing them. Getting this wrong
      // is a ~1.4% swing in the house edge and nobody would spot it from the UI.
      totalReturn += bet.bets.player + bet.bets.banker;
    }
    if (playerPair) totalReturn += Math.floor(bet.bets.playerPair * PAYOUTS.playerPair);
    if (bankerPair) totalReturn += Math.floor(bet.bets.bankerPair * PAYOUTS.bankerPair);

    return {
      multiplier: totalStake > 0 ? totalReturn / totalStake : 0,
      detail: {
        player,
        banker,
        playerTotal,
        bankerTotal,
        outcome,
        natural,
        playerPair,
        bankerPair,
        bets: bet.bets,
        totalStake,
        totalReturn,
      },
    };
  },
};
