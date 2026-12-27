import "server-only";

import { baccaratEngine } from "./baccarat";
import { blackjackEngine } from "./blackjack";
import { coinflipEngine } from "./coinflip";
import { diceEngine } from "./dice";
import { hiloEngine } from "./hilo";
import { limboEngine } from "./limbo";
import { minesEngine } from "./mines";
import { plinkoEngine } from "./plinko";
import { rideTheBusEngine } from "./ride-the-bus";
import { rouletteEngine } from "./roulette";
import { scratchEngine } from "./scratch";
import { slotsEngine } from "./slots";
import { videoPokerEngine } from "./video-poker";
import type { Engine, InstantEngine, StatefulEngine } from "./types";

/**
 * Every solo engine, keyed by game slug.
 *
 * The keys MUST match `src/lib/games.ts`. The assertion below is what enforces
 * that, at module load: a catalogue entry with no engine would render a tile
 * that 404s on the first bet, and an engine with no catalogue entry would be a
 * playable game nobody can find. Both have happened in products that checked
 * neither.
 *
 * The live games (crash, live-roulette, holdem, live-blackjack) are deliberately
 * absent — they are driven by the realtime service, not by this request path.
 */
const ENGINES = {
  dice: diceEngine,
  limbo: limboEngine,
  plinko: plinkoEngine,
  roulette: rouletteEngine,
  baccarat: baccaratEngine,
  scratch: scratchEngine,
  slots: slotsEngine,
  mines: minesEngine,
  blackjack: blackjackEngine,
  hilo: hiloEngine,
  "video-poker": videoPokerEngine,
  coinflip: coinflipEngine,
  "ride-the-bus": rideTheBusEngine,
} as const satisfies Record<string, Engine>;

export type SoloGameKey = keyof typeof ENGINES;

export function getEngine(key: string): Engine | null {
  return (ENGINES as Record<string, Engine>)[key] ?? null;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- see the Engine type's comment */
export function getInstantEngine(key: string): InstantEngine<any> | null {
  const engine = getEngine(key);
  return engine && !engine.stateful ? engine : null;
}

export function getStatefulEngine(key: string): StatefulEngine<any, any> | null {
  const engine = getEngine(key);
  return engine && engine.stateful ? engine : null;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export const SOLO_GAME_KEYS = Object.keys(ENGINES) as SoloGameKey[];
