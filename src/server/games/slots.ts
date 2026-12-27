import "server-only";

import { z } from "zod";

import { FREE_SPIN_MULTIPLIER, LINES, SCATTER, SYMBOLS, WILD } from "@shared/slots.mjs";
import type { InstantEngine, Rng } from "./types";

/**
 * Sunset Reels — a 5×3, 20-line video slot.
 *
 * ============================================================================
 * REELS ARE STRIPS, NOT INDEPENDENT SYMBOL DRAWS.
 * ============================================================================
 *
 * Each reel is a fixed strip of symbols; a spin picks a STOP POSITION on each
 * strip and shows three consecutive symbols from it. That is how a physical
 * slot works and how every real video slot models it, and it is not
 * interchangeable with "pick 15 random symbols":
 *
 *  - Symbol frequency is controlled per reel. The jackpot symbol appears once
 *    on reel 1 and once on reel 5, so five-of-a-kind is rare in a way that is
 *    readable from the strips rather than hidden in a probability table.
 *  - Symbols that are adjacent on a strip appear together, which is what makes
 *    a near-miss look like a near-miss.
 *  - The RTP can be computed by walking the strips, so the number on the tile
 *    is checkable rather than asserted.
 *
 * A spin consumes exactly five integers — one stop per reel — plus whatever the
 * free-spin round needs.
 */

const input = z.object({
  /**
   * The stake is split across 20 lines, so the per-line bet is stake/20. Lines
   * are not selectable: variable line counts mostly exist to confuse players
   * about what they are actually betting.
   */
  lines: z.literal(20).default(20),
});

export type SlotsInput = z.infer<typeof input>;

export const REELS = 5;
export const ROWS = 3;
export { LINES };

/**
 * The symbol table, the line count and the bonus multiplier live in
 * shared/slots.mjs so the board can render the paytable without importing this
 * server-only module. Re-exported here so existing importers are unaffected.
 *
 * THE STRIPS BELOW STAY PRIVATE. They are how often each symbol appears, which
 * would let a client compute a spin from its stop positions.
 */
export { SYMBOLS, WILD, SCATTER, FREE_SPIN_MULTIPLIER } from "@shared/slots.mjs";



/**
 * The strips. Index into SYMBOLS.
 *
 * Reels 1 and 5 carry no wild — a slot with wilds on every reel pays far too
 * often on the top symbol, and the 2000x five-wild line would come in often
 * enough to blow the RTP well past 100%.
 */
export const STRIPS: number[][] = [
  [5, 4, 6, 3, 5, 2, 6, 4, 1, 5, 3, 6, 4, 5, 0, 6, 3, 5, 4, 8, 6, 5, 2, 4, 6, 3, 5, 6, 4, 5],
  [6, 3, 5, 4, 7, 6, 2, 5, 3, 6, 4, 5, 1, 6, 3, 4, 5, 8, 6, 2, 5, 4, 6, 3, 0, 5, 6, 4, 5, 3],
  [4, 6, 3, 5, 2, 6, 7, 4, 5, 3, 6, 1, 5, 4, 6, 3, 8, 5, 6, 2, 4, 5, 0, 6, 3, 5, 4, 6, 5, 3],
  [5, 4, 6, 2, 5, 3, 7, 6, 4, 5, 1, 3, 6, 5, 4, 8, 6, 3, 5, 2, 6, 4, 0, 5, 3, 6, 5, 4, 6, 3],
  [3, 5, 6, 4, 2, 5, 6, 3, 4, 1, 5, 6, 3, 5, 8, 4, 6, 2, 5, 3, 6, 0, 4, 5, 6, 3, 5, 4, 6, 5],
];

/**
 * The 20 paylines, as a row index per reel.
 *
 * Lines are evaluated LEFT TO RIGHT ONLY, starting from reel 1. A "win" that
 * begins on reel 2 does not pay, which is standard and is why three matching
 * symbols on reels 3-4-5 look like a win to a new player and are not.
 */
const PAYLINES: number[][] = [
  [1, 1, 1, 1, 1],
  [0, 0, 0, 0, 0],
  [2, 2, 2, 2, 2],
  [0, 1, 2, 1, 0],
  [2, 1, 0, 1, 2],
  [0, 0, 1, 0, 0],
  [2, 2, 1, 2, 2],
  [1, 0, 0, 0, 1],
  [1, 2, 2, 2, 1],
  [0, 1, 1, 1, 0],
  [2, 1, 1, 1, 2],
  [1, 1, 0, 1, 1],
  [1, 1, 2, 1, 1],
  [0, 1, 0, 1, 0],
  [2, 1, 2, 1, 2],
  [1, 0, 1, 0, 1],
  [1, 2, 1, 2, 1],
  [0, 0, 1, 2, 2],
  [2, 2, 1, 0, 0],
  [0, 2, 0, 2, 0],
];

export type Grid = number[][]; // [reel][row]

function spinGrid(rng: Rng, offset: number): { grid: Grid; stops: number[] } {
  // `offset` shifts the nonce stream so free spins do not repeat the base spin.
  const raw = rng.floats(REELS * (offset + 1)).slice(offset * REELS, offset * REELS + REELS);
  const stops = raw.map((f, reel) => Math.floor(f * STRIPS[reel].length));

  const grid: Grid = stops.map((stop, reel) => {
    const strip = STRIPS[reel];
    return Array.from({ length: ROWS }, (_, row) => strip[(stop + row) % strip.length]);
  });

  return { grid, stops };
}

export type LineWin = {
  line: number;
  symbol: number;
  count: number;
  multiplier: number;
  positions: number[][];
};

/**
 * Scores one grid.
 *
 * Wilds substitute for everything except scatters. The leading symbol of a line
 * is the first NON-wild symbol on it, so a line of W-W-GEM-GEM-GEM pays as five
 * diamonds rather than as two wilds — the version that pays the wild's own
 * (higher) rate for two symbols is a well-known way to accidentally double a
 * slot's RTP.
 */
export function scoreGrid(grid: Grid, perLine: number): { wins: LineWin[]; total: number } {
  const wins: LineWin[] = [];

  for (let lineIndex = 0; lineIndex < PAYLINES.length; lineIndex += 1) {
    const line = PAYLINES[lineIndex];
    const symbols = line.map((row, reel) => grid[reel][row]);

    // Scatters never pay on a line; they pay by count anywhere on the grid.
    const lead = symbols.find((symbol) => symbol !== WILD && symbol !== SCATTER);
    if (lead === undefined) {
      // An all-wild line. Pays as wilds.
      const count = symbols.filter((s) => s === WILD).length;
      if (count >= 3) {
        const multiplier = SYMBOLS[WILD].pays[count - 1] * perLine;
        wins.push({
          line: lineIndex,
          symbol: WILD,
          count,
          multiplier,
          positions: line.slice(0, count).map((row, reel) => [reel, row]),
        });
      }
      continue;
    }

    let count = 0;
    for (const symbol of symbols) {
      if (symbol === lead || symbol === WILD) count += 1;
      else break;
    }

    if (count >= 3) {
      const multiplier = SYMBOLS[lead].pays[count - 1] * perLine;
      if (multiplier > 0) {
        wins.push({
          line: lineIndex,
          symbol: lead,
          count,
          multiplier,
          positions: line.slice(0, count).map((row, reel) => [reel, row]),
        });
      }
    }
  }

  return { wins, total: wins.reduce((sum, win) => sum + win.multiplier, 0) };
}

function countScatters(grid: Grid): { count: number; positions: number[][] } {
  const positions: number[][] = [];
  for (let reel = 0; reel < REELS; reel += 1)
    for (let row = 0; row < ROWS; row += 1)
      if (grid[reel][row] === SCATTER) positions.push([reel, row]);
  return { count: positions.length, positions };
}

/** Three scatters award 8 free spins, four award 12, five award 20. */
const FREE_SPIN_AWARDS: Record<number, number> = { 3: 8, 4: 12, 5: 20 };



export const slotsEngine: InstantEngine<SlotsInput> = {
  key: "slots",
  stateful: false,

  parse: (raw) => input.parse(raw ?? {}),

  play(_bet, rng) {
    // Each line carries 1/20th of the stake, so the paytable's numbers are
    // per-line multipliers and the total is relative to the whole stake.
    const perLine = 1 / LINES;

    const base = spinGrid(rng, 0);
    const baseScore = scoreGrid(base.grid, perLine);
    const scatters = countScatters(base.grid);

    let total = baseScore.total;

    // Scatter pays are on the TOTAL stake, not per line, which is why they are
    // added separately rather than folded into scoreGrid.
    const scatterPay =
      scatters.count >= 3 ? SYMBOLS[SCATTER].pays[scatters.count - 1] : 0;
    total += scatterPay;

    const freeSpinCount = FREE_SPIN_AWARDS[scatters.count] ?? 0;
    const freeSpins: Array<{ grid: Grid; wins: LineWin[]; total: number }> = [];

    // The bonus round is played out here rather than handed to the client as a
    // promise of future spins. A round that spans requests would need its own
    // active_rounds row and its own resume logic, and the player would be able
    // to walk away from a guaranteed positive-expectation sequence — which is
    // free money for anyone who notices.
    for (let i = 0; i < freeSpinCount; i += 1) {
      const spin = spinGrid(rng, i + 1);
      const score = scoreGrid(spin.grid, perLine * FREE_SPIN_MULTIPLIER);
      freeSpins.push({ grid: spin.grid, wins: score.wins, total: score.total });
      total += score.total;
    }

    return {
      multiplier: Math.round(total * 100) / 100,
      detail: {
        grid: base.grid,
        stops: base.stops,
        wins: baseScore.wins,
        scatterCount: scatters.count,
        scatterPositions: scatters.positions,
        scatterPay,
        freeSpinCount,
        freeSpins,
        symbols: SYMBOLS.map((symbol) => symbol.key),
      },
    };
  },
};
