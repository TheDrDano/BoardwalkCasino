"use client";

import { useEffect, useState } from "react";

import type { BoardProps } from "@/components/play/solo-game";
import { Icon, type IconName } from "@/components/icons";
import { LINES, SYMBOLS } from "@shared/slots.mjs";
import { Multiplier } from "@/components/ui";
import { cn } from "@/lib/utils";

/** Sunset Reels — 5x3, 20 lines, wilds and a free-spin round. */

/**
 * Reel symbol -> icon, in the server's SYMBOLS order (src/server/games/slots.ts).
 * The engine sends indices; this array is the only place that decides what one
 * looks like.
 */
const REEL_ICONS: IconName[] = [
  "gem",
  "seven",
  "bell",
  "star",
  "cherry",
  "lemon",
  "grape",
  "clover",
  "burst",
];

/** Tints, so a jackpot line is readable at a glance rather than uniform grey. */
const REEL_TINTS = [
  "text-sea",
  "text-coral",
  "text-sunshine-deep",
  "text-sunshine-deep",
  "text-berry",
  "text-sunshine-deep",
  "text-coral-deep",
  "text-grass",
  "text-coral",
];

type LineWin = { line: number; symbol: number; count: number; multiplier: number; positions: number[][] };
type Spin = { grid: number[][]; wins: LineWin[]; total: number };

/**
 * The paytable, richest first, read straight off the engine.
 *
 * Restating the numbers here would create a second source of truth for what the
 * machine pays — and the copy that is wrong is always the one the player is
 * looking at.
 */
const LINES_SHOWN = LINES;

const EXTRA: Record<string, string> = {
  wild: " (substitutes)",
  scatter: " (free spins)",
};

const PAYTABLE = SYMBOLS.map((symbol, index) => ({
  key: symbol.key,
  index,
  label: symbol.label + (EXTRA[symbol.key] ?? ""),
  pays: symbol.pays as readonly number[],
})).sort((a, b) => b.pays[4] - a.pays[4]);

/**
 * One reel mid-spin.
 *
 * ============================================================================
 * ONE STRIP PER REEL — NOT ONE PER CELL.
 * ============================================================================
 *
 * The first version put a strip inside each of the fifteen cells: fifteen
 * animated elements holding eighteen SVG icons each, so 270 icons being
 * composited every frame. On anything but a fast machine that is visibly
 * choppy, and it looked wrong as well — three cells scrolling independently do
 * not read as one reel turning.
 *
 * This is five strips of six icons, one per column, absolutely positioned over
 * the whole reel and clipped by it. Thirty icons instead of 270, and the column
 * turns as one piece the way a real reel does.
 *
 * Purely decorative — nothing here is derived from the result. See the comment
 * on `stopped` in the board.
 */
const BLUR_STRIP = REEL_ICONS.slice(0, 6);

function ReelBlur({ reel }: { reel: number }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
      {/*
        HEIGHT MATTERS HERE. The strip is two copies of six symbols = twelve
        items, and the loop translates it -50% (exactly one copy). For three
        symbols to fill the reel window, one item must be a third of the
        window — so the strip is 400% of the window and each item is a twelfth
        of that. Getting this wrong makes the symbols the wrong size or the
        loop visibly jump.
      */}
      <div
        className="animate-reel h-[400%] will-change-transform"
        // A different phase per reel, so the five columns are not in lockstep.
        style={{ animationDelay: `${reel * -70}ms` }}
      >
        {[...BLUR_STRIP, ...BLUR_STRIP].map((name, index) => (
          <span key={index} className="flex h-[8.3333%] items-center justify-center">
            <Icon
              name={name}
              size={34}
              className={cn(REEL_TINTS[index % BLUR_STRIP.length], "opacity-60")}
            />
          </span>
        ))}
      </div>
    </div>
  );
}

export function SlotsBoard({ result, busy }: BoardProps) {
  const detail = result?.detail as
    | {
        grid: number[][];
        wins: LineWin[];
        scatterCount: number;
        scatterPositions: number[][];
        freeSpinCount: number;
        freeSpins: Spin[];
      }
    | undefined;

  /**
   * The free-spin round is played out server-side in one request, so the client
   * receives every spin at once. Stepping through them here is what makes a
   * twenty-spin bonus feel like a bonus rather than a single number appearing.
   */
  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep(0);
    if (!detail?.freeSpins?.length) return;

    // -1 is the base spin; 0..n-1 are the free spins.
    const timer = setInterval(() => {
      setStep((current) => {
        if (current >= detail.freeSpins.length) {
          clearInterval(timer);
          return current;
        }
        return current + 1;
      });
    }, 900);

    return () => clearInterval(timer);
  }, [result?.betId]);

  /**
   * How many reels have stopped, left to right.
   *
   * ============================================================================
   * THE OUTCOME IS ALREADY DECIDED. THIS ONLY CONTROLS WHEN IT IS SHOWN.
   * ============================================================================
   *
   * The grid arrives complete in the bet response — the reels are not deciding
   * anything as they turn, and it would be dishonest to imply they were. What
   * the stagger buys is legibility: five columns appearing at once gives the
   * eye nowhere to start, and a line win that lands on the fifth reel is
   * invisible if the fifth reel arrived at the same moment as the first.
   *
   * It is bounded and self-cancelling, so a fast player clicking straight
   * through never waits on it: a new spin resets the whole sequence.
   */
  const [stopped, setStopped] = useState(5);

  useEffect(() => {
    if (!result) return;

    setStopped(0);
    const timers = [0, 1, 2, 3, 4].map((reel) =>
      setTimeout(() => setStopped(reel + 1), 240 + reel * 150),
    );

    return () => timers.forEach(clearTimeout);
    // `step` is in here so each free spin gets its own turn of the reels
    // rather than the whole bonus round appearing as a flicker.
  }, [result?.betId, step]);

  const showingFree = detail && step > 0 && step <= detail.freeSpins.length;
  const spin: { grid: number[][]; wins: LineWin[] } | null = detail
    ? showingFree
      ? detail.freeSpins[step - 1]
      : { grid: detail.grid, wins: detail.wins }
    : null;

  const litCells = new Set<string>();
  for (const win of spin?.wins ?? []) {
    for (const [reel, row] of win.positions) litCells.add(`${reel}:${row}`);
  }
  if (!showingFree) {
    for (const [reel, row] of detail?.scatterPositions ?? []) litCells.add(`${reel}:${row}`);
  }

  return (
    <div className="flex h-full flex-col justify-center gap-5">
      {showingFree ? (
        <p className="text-center text-sm font-black uppercase tracking-wider text-sunshine-deep animate-pulse-glow">
          Free spin {step} of {detail?.freeSpins.length} — wins tripled
        </p>
      ) : detail?.freeSpinCount ? (
        <p className="text-center text-sm font-black uppercase tracking-wider text-sunshine-deep">
          {detail.scatterCount} scatters — {detail.freeSpinCount} free spins!
        </p>
      ) : null}

      {/* The cabinet. Five reels of three, with a gradient frame so it reads as
          a machine rather than a spreadsheet. */}
      <div className="mx-auto w-full max-w-xl rounded-2xl border-2 border-sunshine/25 bg-gradient-to-b from-sand to-paper p-3">
        <div className="grid grid-cols-5 gap-1.5">
          {Array.from({ length: 5 }).map((_, reel) => {
            const turning = busy || reel >= stopped;

            return (
              <div key={reel} className="relative">
                <div className="grid grid-rows-3 gap-1.5">
                  {Array.from({ length: 3 }).map((_, row) => {
                    const symbol = spin?.grid?.[reel]?.[row];
                    const lit = litCells.has(`${reel}:${row}`);

                    return (
                      <div
                        key={row}
                        className={cn(
                          // transition-colors, NOT transition-all. `all`
                          // animates the transform too, which fights the pop
                          // keyframes on the same element and makes a win look
                          // like it is stuttering rather than landing.
                          "flex aspect-square items-center justify-center rounded-lg border transition-colors",
                          lit && !turning
                            ? "animate-pop border-sunshine bg-sunshine/20"
                            : "border-line/60 bg-sand/60",
                        )}
                        style={
                          lit && !turning
                            ? { animationDelay: `${(reel * 3 + row) * 40}ms` }
                            : undefined
                        }
                      >
                        {/* Hidden rather than unmounted while the reel turns,
                            so stopping does not reflow the column. */}
                        <span className={turning ? "invisible" : undefined}>
                          {symbol === undefined ? (
                            <Icon name="question" size={30} className="opacity-25" />
                          ) : (
                            <Icon
                              name={REEL_ICONS[symbol]}
                              size={34}
                              className={REEL_TINTS[symbol]}
                            />
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {turning ? <ReelBlur reel={reel} /> : null}
              </div>
            );
          })}
        </div>
      </div>

      {spin && spin.wins.length > 0 ? (
        <div className="mx-auto flex w-full max-w-xl flex-wrap justify-center gap-1">
          {spin.wins.slice(0, 8).map((win, index) => (
            <span
              key={index}
              className="tnum rounded-md bg-grass/12 px-2 py-0.5 text-[10px] font-bold text-grass"
            >
              line {win.line + 1}: {win.count}×
              <Icon name={REEL_ICONS[win.symbol]} size={12} className="mx-0.5 inline align-[-2px]" />
              · {win.multiplier.toFixed(2)}×
            </span>
          ))}
          {spin.wins.length > 8 ? (
            <span className="rounded-md bg-mist px-2 py-0.5 text-[10px] font-bold text-ink-soft">
              +{spin.wins.length - 8} more
            </span>
          ) : null}
        </div>
      ) : null}

      {result ? (
        <p className="text-center">
          <Multiplier value={result.multiplier} className="text-2xl" />
        </p>
      ) : null}

      {/* --------------------------------------------------------- paytable */}
      {/*
        WHAT PAYS WHAT, ON THE MACHINE.

        A slot whose paytable is hidden behind a menu is asking you to gamble on
        rules you have not read. Every value here is the real per-line figure
        from src/server/games/slots.ts divided by the 20 lines, so it is the
        multiple of YOUR STAKE — which is the number that actually matters and
        the one slot machines are worst at showing.

        Ordered richest first, so "good" and "bad" is the reading order.
      */}
      <details className="mx-auto w-full max-w-xl" open={!result}>
        <summary className="cursor-pointer text-center text-[11px] font-black uppercase tracking-wider text-ink-faint">
          Paytable
        </summary>

        <div className="mt-2 overflow-hidden rounded-xl border-2 border-line">
          <div className="grid grid-cols-[1fr_repeat(3,3.5rem)] items-center gap-1 border-b-2 border-line bg-mist px-2 py-1.5 text-[10px] font-black uppercase tracking-wide text-ink-faint">
            <span>Symbol</span>
            <span className="text-right">3</span>
            <span className="text-right">4</span>
            <span className="text-right">5</span>
          </div>

          {PAYTABLE.map((row) => (
            <div
              key={row.key}
              className={cn(
                "grid grid-cols-[1fr_repeat(3,3.5rem)] items-center gap-1 border-b border-line/60 px-2 py-1 last:border-0",
                row.key === "wild" || row.key === "scatter" ? "bg-sunshine-wash" : "",
              )}
            >
              <span className="flex items-center gap-2 text-xs font-bold text-ink">
                <Icon
                  name={REEL_ICONS[row.index]}
                  size={18}
                  className={REEL_TINTS[row.index]}
                />
                {row.label}
              </span>

              {[2, 3, 4].map((count) => {
                const pays = row.pays[count] / LINES_SHOWN;
                return (
                  <span
                    key={count}
                    className={cn(
                      "tnum text-right text-[11px] font-bold",
                      pays === 0
                        ? "text-ink-faint/40"
                        : pays >= 10
                          ? "text-sunshine-deep"
                          : pays >= 1
                            ? "text-grass"
                            : "text-ink-soft",
                    )}
                  >
                    {pays === 0 ? "-" : `${pays >= 1 ? pays.toFixed(0) : pays.toFixed(2)}x`}
                  </span>
                );
              })}
            </div>
          ))}
        </div>

        <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
          Multiples of your whole stake, on one payline. Left to right from reel one only. Grapes
          and lemons need four to pay at all — three of them is not a win, and a machine that paid
          for it would just be handing back less than you staked. Three scatters anywhere start the
          free spins, where every win is tripled.
        </p>
      </details>

      {!result ? (
        <p className="text-center text-xs text-ink-faint">
          Five reels, twenty lines. Pull the lever to spin.
        </p>
      ) : null}
    </div>
  );
}
