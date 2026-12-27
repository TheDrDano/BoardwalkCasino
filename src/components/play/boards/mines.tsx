"use client";

import { useEffect } from "react";

import type { BoardProps } from "@/components/play/solo-game";
import { Icon } from "@/components/icons";
import { Button, Multiplier } from "@/components/ui";
import { cn } from "@/lib/utils";

export function MinesBoard({ result, round, input, setInput, busy, act }: BoardProps) {
  const mines = (input.mines as number) ?? 3;

  useEffect(() => {
    if (input.mines === undefined) setInput({ mines: 3 });
  }, [input.mines, setInput]);

  const state = round?.state as
    | { revealed: number[]; minePositions?: number[]; ladder: number[]; next: number; mines: number }
    | undefined;

  // Once the round settles the layout is on the result; while it is open only
  // the revealed tiles are known to the client.
  const revealed = state?.revealed ?? ((result?.detail.revealed as number[]) ?? []);
  const positions =
    state?.minePositions ?? ((result?.detail.minePositions as number[] | undefined) ?? null);
  const bustTile = result?.detail.bustTile as number | undefined;

  const open = Boolean(round);

  return (
    <div className="flex flex-col items-center justify-center gap-6 group-data-wide/fit:flex-row group-data-wide/fit:gap-10">
      <div className="grid w-full max-w-[380px] grid-cols-5 gap-2">
        {Array.from({ length: 25 }).map((_, tile) => {
          const isRevealed = revealed.includes(tile);
          const isMine = positions?.includes(tile) ?? false;
          const isBust = bustTile === tile;

          return (
            <button
              key={tile}
              type="button"
              disabled={!open || busy || isRevealed}
              onClick={() => act({ action: "reveal", tile })}
              className={cn(
                "flex aspect-square items-center justify-center rounded-xl border text-2xl transition-all",
                isBust
                  ? "animate-pop border-berry bg-berry/25"
                  : isRevealed && !isMine
                    ? "animate-pop border-grass/50 bg-grass/15"
                    : isMine
                      ? "border-berry/40 bg-berry/10 opacity-70"
                      : open
                        ? "border-line bg-mist hover:border-sea/50 hover:bg-mist"
                        : "border-line/50 bg-sand/40",
                !open && !isRevealed && "opacity-60",
              )}
            >
              {isBust ? (
                <Icon name="burst" size={26} className="text-berry" />
              ) : isRevealed && !isMine ? (
                <Icon name="gem" size={24} className="text-sea" />
              ) : isMine ? (
                <Icon name="bomb" size={24} className="text-berry/70" />
              ) : null}
            </button>
          );
        })}
      </div>

      {open ? (
        <div className="w-full max-w-sm space-y-3 group-data-wide/fit:max-w-[280px]">
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl border border-line bg-sand/40 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Current</p>
              <Multiplier value={round?.cashout ?? 1} className="text-lg" />
            </div>
            <div className="rounded-xl border border-line bg-sand/40 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Next tile</p>
              <Multiplier value={state?.next ?? 0} className="text-lg" />
            </div>
          </div>

          <Button
            variant="cash"
            className="w-full py-3"
            disabled={busy || revealed.length === 0}
            onClick={() => act({ action: "cashout" })}
          >
            Cash out {(round?.cashout ?? 1).toFixed(2)}×
          </Button>
        </div>
      ) : (
        <div className="w-full max-w-sm group-data-wide/fit:max-w-[280px]">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Mines: <span className="tnum text-ink">{mines}</span>
          </p>
          <input
            type="range"
            min={1}
            max={24}
            value={mines}
            disabled={busy}
            onChange={(event) => setInput({ mines: Number(event.target.value) })}
            className="w-full accent-coral"
            aria-label="Number of mines"
          />
          <div className="mt-2 flex gap-1.5">
            {[1, 3, 5, 10, 24].map((value) => (
              <button
                key={value}
                type="button"
                disabled={busy}
                onClick={() => setInput({ mines: value })}
                className={cn(
                  "tnum flex-1 rounded-lg border py-1.5 text-xs font-bold transition-colors",
                  mines === value
                    ? "border-coral/60 bg-coral/15 text-coral"
                    : "border-line bg-sand/40 text-ink-faint hover:text-ink",
                )}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
