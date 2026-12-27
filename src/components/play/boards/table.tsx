"use client";

import { useEffect } from "react";

import { RouletteWheel } from "@/components/play/roulette-wheel";
import type { BoardProps } from "@/components/play/solo-game";
import { Chips } from "@/components/ui";
import { cn } from "@/lib/utils";

/** Roulette — played by putting chips on a layout. */

/* -------------------------------------------------------------------------- */
/* Roulette                                                                    */
/* -------------------------------------------------------------------------- */

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

type Placed = { type: string; numbers: number[]; index?: number; amount: number };

/**
 * The felt.
 *
 * Only the bets that can be placed by tapping ONE thing are offered: straight
 * up, the outside bets, dozens and columns. Splits, streets and corners exist in
 * the engine and settle correctly, but placing one needs a drag across a
 * chip-sized gap between two numbers, which on a phone is a coin flip as to
 * which bet you actually get. A control that half the time places the wrong bet
 * is worse than no control.
 */
export function RouletteBoard({ result, input, setInput, busy, stake }: BoardProps) {
  const bets = (input.bets as Placed[]) ?? [];

  useEffect(() => {
    if (input.bets === undefined) setInput({ bets: [] });
  }, [input.bets, setInput]);

  const detail = result?.detail as { pocket: number; color: string } | undefined;
  const unit = Math.max(1, Math.floor(stake || 100));

  const keyOf = (bet: { type: string; numbers: number[]; index?: number }) =>
    `${bet.type}:${bet.numbers.join(",")}:${bet.index ?? ""}`;

  const add = (bet: Omit<Placed, "amount">) => {
    const next = [...bets];
    const at = next.findIndex((b) => keyOf(b) === keyOf(bet));
    // Tapping the same spot twice stacks chips rather than replacing them,
    // which is how it works on a real layout.
    if (at >= 0) next[at] = { ...next[at], amount: next[at].amount + unit };
    else next.push({ ...bet, amount: unit });
    setInput({ bets: next });
  };

  /**
   * Takes one chip back off a spot.
   *
   * ========================================================================
   * WHY LEFT-CLICK CANNOT BE BOTH "ADD" AND "REMOVE"
   * ========================================================================
   *
   * A single button that toggles cannot stack: the second click on a number
   * would take the chip off instead of doubling the bet, and there would be
   * no way to put three chips on 17. Real felt adds on click and lifts with a
   * separate gesture, so: LEFT-CLICK ADDS, RIGHT-CLICK REMOVES ONE, and Undo
   * lifts the last chip placed. Nothing is committed until Bet, so all three
   * are free.
   */
  const remove = (bet: Omit<Placed, "amount">) => {
    const next = [...bets];
    const at = next.findIndex((b) => keyOf(b) === keyOf(bet));
    if (at < 0) return;

    if (next[at].amount <= unit) next.splice(at, 1);
    else next[at] = { ...next[at], amount: next[at].amount - unit };

    setInput({ bets: next });
  };

  /** Lifts the most recently placed chip, whichever spot it went on. */
  const undo = () => {
    if (bets.length === 0) return;
    const next = [...bets];
    const last = next[next.length - 1];
    if (last.amount <= unit) next.pop();
    else next[next.length - 1] = { ...last, amount: last.amount - unit };
    setInput({ bets: next });
  };
  const amountOn = (type: string, numbers: number[] = [], index?: number) =>
    bets.find((b) => keyOf(b) === keyOf({ type, numbers, index }))?.amount ?? 0;

  const total = bets.reduce((sum, bet) => sum + bet.amount, 0);

  return (
    <div className="flex h-full flex-col justify-center gap-5">
      {/* A real wheel: it spins one way, the ball rolls the other and drops
          into the pocket the server already decided. */}
      <RouletteWheel
        pocket={detail?.pocket ?? null}
        spinning={Boolean(detail)}
        durationMs={4_000}
        size={260}
      />

      <div className="mx-auto w-full max-w-2xl overflow-x-auto">
        <div className="flex min-w-[520px] gap-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => add({ type: "straight", numbers: [0] })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        remove({ type: "straight", numbers: [0] });
                      }}
            className={cn(
              "flex w-10 items-center justify-center rounded-lg bg-table-green text-sm font-black text-white transition-transform hover:scale-105",
              amountOn("straight", [0]) > 0 && "ring-2 ring-sunshine",
            )}
          >
            0
          </button>

          <div className="grid flex-1 grid-rows-3 gap-1">
            {[2, 1, 0].map((row) => (
              <div key={row} className="grid grid-cols-12 gap-1">
                {Array.from({ length: 12 }).map((_, column) => {
                  const number = column * 3 + row + 1;
                  return (
                    <button
                      key={number}
                      type="button"
                      disabled={busy}
                      onClick={() => add({ type: "straight", numbers: [number] })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        remove({ type: "straight", numbers: [number] });
                      }}
                      className={cn(
                        "tnum aspect-square rounded text-xs font-black text-white transition-transform hover:scale-110",
                        RED.has(number) ? "bg-table-red" : "bg-table-black text-white ring-1 ring-line",
                        amountOn("straight", [number]) > 0 && "ring-2 ring-sunshine",
                        detail?.pocket === number && "ring-4 ring-ink",
                      )}
                    >
                      {number}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          <div className="grid grid-rows-3 gap-1">
            {[0, 1, 2].map((column) => (
              <button
                key={column}
                type="button"
                disabled={busy}
                onClick={() => add({ type: "column", numbers: [], index: 2 - column })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        remove({ type: "column", numbers: [], index: 2 - column });
                      }}
                className={cn(
                  "w-10 rounded-lg border border-line bg-mist text-[10px] font-black text-ink-soft",
                  amountOn("column", [], 2 - column) > 0 && "ring-2 ring-sunshine",
                )}
              >
                2:1
              </button>
            ))}
          </div>
        </div>

        <div className="mt-1 grid min-w-[520px] grid-cols-3 gap-1">
          {["1st 12", "2nd 12", "3rd 12"].map((label, index) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              onClick={() => add({ type: "dozen", numbers: [], index })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        remove({ type: "dozen", numbers: [], index });
                      }}
              className={cn(
                "rounded-lg border border-line bg-mist py-2 text-xs font-black text-ink-soft",
                amountOn("dozen", [], index) > 0 && "ring-2 ring-sunshine",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mt-1 grid min-w-[520px] grid-cols-6 gap-1">
          {[
            { type: "low", label: "1-18" },
            { type: "even", label: "Even" },
            { type: "red", label: "Red" },
            { type: "black", label: "Black" },
            { type: "odd", label: "Odd" },
            { type: "high", label: "19-36" },
          ].map((bet) => (
            <button
              key={bet.type}
              type="button"
              disabled={busy}
              onClick={() => add({ type: bet.type, numbers: [] })}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        remove({ type: bet.type, numbers: [] });
                      }}
              className={cn(
                "rounded-lg py-2 text-xs font-black transition-colors",
                bet.type === "red"
                  ? "bg-table-red text-white"
                  : bet.type === "black"
                    ? "bg-table-black text-white ring-1 ring-line"
                    : "border border-line bg-mist text-ink-soft",
                amountOn(bet.type) > 0 && "ring-2 ring-sunshine",
              )}
            >
              {bet.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-3">
        <p className="text-xs font-bold text-ink-faint">
          On the felt: <Chips credits={total} className="text-sunshine" />
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy || bets.length === 0}
            onClick={undo}
            className="rounded-lg border-2 border-line bg-paper px-3 py-1.5 text-xs font-bold text-ink-soft hover:text-ink disabled:opacity-40"
          >
            Undo chip
          </button>
          <button
            type="button"
            disabled={busy || bets.length === 0}
            onClick={() => setInput({ bets: [] })}
            className="rounded-lg border-2 border-line bg-paper px-3 py-1.5 text-xs font-bold text-ink-soft hover:text-ink disabled:opacity-40"
          >
            Clear
          </button>
        </div>
      </div>

      <p className="text-center text-[11px] text-ink-faint">
        Left-click adds a chip, right-click takes one back, Undo lifts the last one. Nothing is
        committed until you press Bet.
      </p>
    </div>
  );
}

