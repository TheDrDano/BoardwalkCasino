import type { ComponentType } from "react";

import type { BoardProps } from "@/components/play/solo-game";
import { BaccaratBoard, BlackjackBoard, HiLoBoard, VideoPokerBoard } from "./cards";
import { DiceBoard } from "./dice";
import { MinesBoard } from "./mines";
import { PlinkoBoard } from "./plinko";
import { RideTheBusBoard } from "./ride-the-bus";
import { CoinflipBoard } from "./coinflip";
import { LimboBoard } from "./limbo";
import { SlotsBoard } from "./slots";
import { RouletteBoard } from "./table";

/**
 * Game slug -> board component.
 *
 * Keys match `src/lib/games.ts` and `src/server/games/registry.ts`. A game with
 * an engine but no board renders a "no board yet" message rather than crashing
 * the page — the right failure while a game is being built, but every game here
 * has one, so seeing that message means someone added an engine and forgot this
 * file.
 *
 * Wheel, Keno, Sic Bo and Casino War were removed. Wheel and War had no decision
 * in them at all beyond the stake; Keno was slow, with a long dead stretch
 * between picking numbers and learning anything; Sic Bo carried thirty bet types
 * across a felt that could not be read on a phone. A shorter list of games worth
 * playing beats a longer one padded out with games that exist to be counted.
 */
export const BOARDS: Record<string, ComponentType<BoardProps>> = {
  dice: DiceBoard,
  limbo: LimboBoard,
  coinflip: CoinflipBoard,

  mines: MinesBoard,
  plinko: PlinkoBoard,

  blackjack: BlackjackBoard,
  "video-poker": VideoPokerBoard,
  hilo: HiLoBoard,
  "ride-the-bus": RideTheBusBoard,
  baccarat: BaccaratBoard,

  roulette: RouletteBoard,

  slots: SlotsBoard,
};
