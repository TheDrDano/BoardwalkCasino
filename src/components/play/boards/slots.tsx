"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { ArtDefs, SlotSymbol } from "@/components/play/art";
import { SLOTS_SPIN_MS, slotsFreeSpinMs, SLOTS_BONUS_MS, type BoardProps } from "@/components/play/solo-game";
import { motion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { LINES, SYMBOLS } from "@shared/slots.mjs";

/** Sunset Reels — 5x3, 20 lines, wilds and a free-spin round. */

type LineWin = { line: number; symbol: number; count: number; multiplier: number; positions: number[][] };
type Spin = { grid: number[][]; wins: LineWin[] };

const EXTRA: Record<string, string> = {
  wild: " (substitutes)",
  scatter: " (free spins)",
};

/** Read straight off the engine, richest first, so it can't say anything else than what is paid. */
const PAYTABLE = SYMBOLS.map((symbol, index) => ({
  key: symbol.key,
  index,
  label: symbol.label + (EXTRA[symbol.key] ?? ""),
  pays: symbol.pays as readonly number[],
})).sort((a, b) => b.pays[4] - a.pays[4]);

/** What a machine shows that nobody has played yet. */
const IDLE = [
  [3, 0, 4],
  [6, 1, 2],
  [7, 8, 5],
  [2, 1, 3],
  [4, 0, 6],
];

const LINE_COLORS = ["berry", "sea", "grass", "coral", "sunshine-deep", "sea-deep", "berry-deep", "grass-deep"];

/**
 * One reel: a strip that rolls down past the window and stops on what the server drew.
 *
 * What rolls past in between is made up, and only there to look at.
 */
function Reel({
  symbols,
  spinId,
  ms,
  lit,
}: {
  symbols: number[];
  /** Different for every spin. */
  spinId: string;
  ms: number;
  lit: (row: number) => boolean;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState({ spinId, symbols, passing: [] as number[], before: symbols });

  if (shown.spinId !== spinId) {
    const random = () => Math.floor(Math.random() * SYMBOLS.length);
    setShown({
      spinId,
      symbols,
      passing: Array.from({ length: Math.round(ms / 62) }, random),
      before: shown.symbols,
    });
  }

  // From the top: one that peeks in when the reel overshoots, the result, what rolls past, and
  // what was there before.
  const all = [(symbols[0] + 4) % SYMBOLS.length, ...shown.symbols, ...shown.passing, ...shown.before];

  useLayoutEffect(() => {
    if (shown.passing.length === 0) return;
    if (motion() === "off") return;
    const at = (items: number) => `translateY(${(-items / all.length) * 100}%)`;
    const animation = strip.current!.animate(
      [
        { transform: at(all.length - 3), easing: "cubic-bezier(0.3, 0.1, 0.35, 1)" },
        { transform: at(0.8), offset: 0.88, easing: "ease-in-out" },
        { transform: at(1) },
      ],
      { duration: ms },
    );
    return () => animation.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.spinId]);

  return (
    <div className="reel relative aspect-[1/3] overflow-hidden">
      <div
        ref={strip}
        className="absolute inset-x-0 top-0 will-change-transform"
        style={{ height: `${(all.length / 3) * 100}%`, transform: `translateY(${(-1 / all.length) * 100}%)` }}
      >
        {all.map((symbol, index) => {
          const row = index - 1;
          const winning = row >= 0 && row < 3 && lit(row);
          return (
            <div
              key={index}
              className="relative flex items-center justify-center"
              style={{ height: `${100 / all.length}%` }}
            >
              {winning ? <span className="absolute inset-[4%] animate-pulse-glow rounded-xl bg-sunshine/55 ring-2 ring-sunshine" /> : null}
              <SlotSymbol symbol={symbol} className={cn("relative w-[74%] drop-shadow-sm", winning && "animate-pop")} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Bulbs({ count }: { count: number }) {
  return (
    <span className="flex justify-between px-1" aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <i
          key={index}
          className="animate-bulb h-2 w-2 rounded-full bg-[oklch(0.96_0.1_95)] shadow-[0_0_6px_2px_oklch(0.85_0.15_85/0.8)]"
          style={{ animationDelay: `${(index % 2) * -0.5}s` }}
        />
      ))}
    </span>
  );
}

export function SlotsBoard({ result, revealing }: BoardProps) {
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
  const free = detail?.freeSpins.length ?? 0;

  /** 0 is the spin itself, and the free spins come after it. */
  const [turn, setTurn] = useState({ betId: result?.betId, step: 0, still: true });
  const current = turn.betId === result?.betId ? turn : { betId: result?.betId, step: 0, still: false };

  // The server has played all the free spins already. Here they're shown one at a time.
  useEffect(() => {
    if (!result) return;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const at = (ms: number, step: number, still: boolean) =>
      timers.push(setTimeout(() => setTurn({ betId: result.betId, step, still }), ms));
    at(SLOTS_SPIN_MS, 0, true);
    const each = slotsFreeSpinMs(free);
    for (let step = 1; step <= free; step += 1) {
      const start = SLOTS_SPIN_MS + SLOTS_BONUS_MS + (step - 1) * each;
      at(start, step, false);
      at(start + each * 0.62, step, true);
    }
    return () => timers.forEach(clearTimeout);
    // `free` belongs to the bet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result?.betId]);

  const { step, still } = current;
  const spin: Spin | null = detail ? (step > 0 ? detail.freeSpins[step - 1] : detail) : null;
  const wins = still ? (spin?.wins ?? []) : [];

  const lit = new Set<string>();
  for (const win of wins) for (const [reel, row] of win.positions) lit.add(`${reel}:${row}`);
  if (still && step === 0) for (const [reel, row] of detail?.scatterPositions ?? []) lit.add(`${reel}:${row}`);

  const stopAt = (reel: number) =>
    step > 0
      ? slotsFreeSpinMs(free) * (0.34 + reel * 0.07)
      : SLOTS_SPIN_MS - 100 - (4 - reel) * 260;

  const sign =
    step > 0
      ? `Free spin ${step} of ${free} · wins tripled`
      : still && detail?.freeSpinCount
        ? `${detail.scatterCount} sunsets: ${detail.freeSpinCount} free spins!`
        : null;

  return (
    <div className="flex flex-col items-center justify-center gap-4 group-data-wide/fit:flex-row group-data-wide/fit:items-center group-data-wide/fit:gap-8">
      <ArtDefs />

      <div className="cabinet w-full max-w-[600px] rounded-[2rem] p-3.5 sm:p-4">
        <div className="rounded-t-3xl rounded-b-lg border-2 border-sunshine bg-[oklch(0.3_0.1_268)] px-3 py-2">
          <Bulbs count={13} />
          <p
            className={cn(
              "py-1 text-center font-black uppercase tracking-[0.12em] text-sunshine [text-shadow:0_2px_0_oklch(0.4_0.16_26)]",
              sign ? "animate-pulse-glow text-base leading-9 tracking-wide sm:text-lg sm:leading-9" : "text-2xl sm:text-3xl",
            )}
            role="status"
          >
            {sign ?? "Sunset Reels"}
          </p>
          <Bulbs count={13} />
        </div>

        <div className="relative mt-3 grid grid-cols-5 gap-1 rounded-xl bg-[oklch(0.52_0.12_60)] p-1.5 shadow-[inset_0_4px_10px_rgba(0,0,0,0.6)] sm:gap-1.5">
          {IDLE.map((idle, reel) => (
            <Reel
              key={reel}
              symbols={spin?.grid[reel] ?? idle}
              spinId={result ? `${result.betId}:${step}` : "idle"}
              ms={stopAt(reel)}
              lit={(row) => lit.has(`${reel}:${row}`)}
            />
          ))}
          {wins.length > 0 ? (
            <svg viewBox="0 0 500 300" preserveAspectRatio="none" className="pointer-events-none absolute inset-1.5" aria-hidden>
              {wins.map((win, index) => (
                <polyline
                  key={win.line}
                  points={win.positions.map(([reel, row]) => `${reel * 100 + 50},${row * 100 + 50}`).join(" ")}
                  fill="none"
                  stroke={`var(--color-${LINE_COLORS[index % LINE_COLORS.length]})`}
                  strokeWidth="5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  opacity="0.75"
                />
              ))}
            </svg>
          ) : null}
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-[oklch(0.17_0.03_268)] px-4 py-2 shadow-[inset_0_2px_6px_black]">
          <span className="min-w-0 truncate text-xs font-bold text-sunshine/80">
            {wins.length > 0
              ? wins.length === 1
                ? `Line ${wins[0].line + 1}: ${wins[0].count} × ${SYMBOLS[wins[0].symbol].label}`
                : `${wins.length} lines`
              : result && still && !revealing
                ? "Spin again"
                : result
                  ? "Good luck"
                  : `${LINES} lines, pull the lever`}
          </span>
          <span className="tnum whitespace-nowrap text-xl font-black text-sunshine [text-shadow:0_0_10px_oklch(0.8_0.15_76/0.6)]">
            {(result && !revealing ? result.multiplier : wins.reduce((sum, win) => sum + win.multiplier, 0)).toFixed(2)}×
          </span>
        </div>
      </div>

      <div className="hidden w-[350px] group-data-wide/fit:block">
        <Paytable />
      </div>
      <details className="w-full max-w-[600px] group-data-wide/fit:hidden">
        <summary className="cursor-pointer text-center text-[11px] font-black uppercase tracking-wider text-ink-faint">
          Paytable
        </summary>
        <div className="mt-2">
          <Paytable />
        </div>
      </details>
    </div>
  );
}

/** Multiples of the whole stake, which is the number that matters and the one most machines hide. */
function Paytable() {
  return (
    <div>
      <div className="overflow-hidden rounded-xl border-2 border-line">
        <div className="grid grid-cols-[1fr_repeat(3,3.2rem)] items-center gap-1 border-b-2 border-line bg-mist px-2 py-1.5 text-[10px] font-black uppercase tracking-wide text-ink-faint">
          <span>Symbol</span>
          <span className="text-right">3</span>
          <span className="text-right">4</span>
          <span className="text-right">5</span>
        </div>

        {PAYTABLE.map((row) => (
          <div
            key={row.key}
            className={cn(
              "grid grid-cols-[1fr_repeat(3,3.2rem)] items-center gap-1 border-b border-line/60 px-2 py-0.5 last:border-0",
              row.key === "wild" || row.key === "scatter" ? "bg-sunshine-wash" : "",
            )}
          >
            <span className="flex items-center gap-2 text-xs font-bold text-ink">
              <SlotSymbol symbol={row.index} className="h-7 w-7 shrink-0" />
              {row.label}
            </span>

            {[2, 3, 4].map((count) => {
              const pays = row.pays[count] / LINES;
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
                  {pays === 0 ? "-" : `${pays >= 1 ? pays.toFixed(0) : pays.toFixed(2)}×`}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
        Multiples of your whole stake, for one line. Lines pay from the first reel to the right. Three sunsets
        anywhere start the free spins, where every win is tripled.
      </p>
    </div>
  );
}
