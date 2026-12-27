"use client";

import { useEffect } from "react";

import { ArtDefs, Gem, SeaMine } from "@/components/play/art";
import type { BoardProps } from "@/components/play/solo-game";
import { Button, Multiplier } from "@/components/ui";
import { cn } from "@/lib/utils";

/** A beach to dig up: gems under some of the sand, and sea mines under the rest. */

/** Loose sand that flies off when a hole is dug. */
const GRAINS = Array.from({ length: 10 }, (_, index) => {
  const angle = (index / 10) * Math.PI * 2 + 0.3;
  const far = 46 + (index % 3) * 14;
  return { x: Math.cos(angle) * far, y: Math.sin(angle) * far - 16, size: 5 + (index % 4) * 1.5 };
});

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
  const revealed = state?.revealed ?? (result?.detail.revealed as number[]) ?? [];
  const positions = state?.minePositions ?? (result?.detail.minePositions as number[] | undefined) ?? null;
  const bustTile = round ? undefined : (result?.detail.bustTile as number | undefined);

  const open = Boolean(round);

  return (
    <div className="flex flex-col items-center justify-center gap-6 group-data-wide/fit:flex-row group-data-wide/fit:gap-10">
      <ArtDefs />
      <div
        // Everything shakes when one goes off.
        key={bustTile === undefined ? "calm" : result?.betId}
        className={cn("beach w-full max-w-[410px] rounded-3xl p-3.5", bustTile !== undefined && "animate-quake")}
      >
        <div className="grid grid-cols-5 gap-2">
          {Array.from({ length: 25 }).map((_, tile) => {
            const isMine = positions?.includes(tile) ?? false;
            const isBust = bustTile === tile;
            const gem = revealed.includes(tile) && !isMine;
            const dug = gem || isMine;

            return (
              <button
                key={tile}
                type="button"
                disabled={!open || busy || dug}
                onClick={() => act({ action: "reveal", tile })}
                aria-label={gem ? "Gem" : isMine ? "Mine" : `Dig at ${tile + 1}`}
                className={cn(
                  "relative aspect-square rounded-xl",
                  dug ? "sand-hole" : "sand-heap",
                  !dug && open && "enabled:cursor-pointer enabled:hover:-translate-y-0.5 enabled:hover:brightness-108 enabled:active:translate-y-0.5",
                  !dug && !open && "brightness-95",
                  isBust && "z-10",
                )}
              >
                {gem || isBust ? (
                  <span className="pointer-events-none absolute inset-0" aria-hidden>
                    {GRAINS.map((grain, index) => (
                      <i
                        key={index}
                        className="animate-grain absolute left-1/2 top-1/2 rounded-full"
                        style={{
                          width: grain.size,
                          height: grain.size,
                          background: isBust ? "oklch(0.75 0.18 55)" : "oklch(0.84 0.07 80)",
                          ["--gx" as string]: `${grain.x * (isBust ? 1.8 : 1)}px`,
                          ["--gy" as string]: `${grain.y * (isBust ? 1.8 : 1)}px`,
                        }}
                      />
                    ))}
                  </span>
                ) : null}
                {isBust ? <span className="animate-blast pointer-events-none absolute inset-0 rounded-full" aria-hidden /> : null}
                {dug ? (
                  <svg
                    viewBox="0 0 100 100"
                    className={cn(
                      "absolute inset-[14%] drop-shadow-md",
                      gem || isBust ? "animate-pop" : "animate-rise",
                      // Mines you didn't step on are only there to see what was where.
                      isMine && !isBust && "opacity-75",
                    )}
                    aria-hidden
                  >
                    {gem ? <Gem /> : <SeaMine />}
                  </svg>
                ) : null}
              </button>
            );
          })}
        </div>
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
