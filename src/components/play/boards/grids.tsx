"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import type { BoardProps } from "@/components/play/solo-game";
import { Icon } from "@/components/icons";
import { Button, Chips, Multiplier } from "@/components/ui";
import { cn } from "@/lib/utils";

/** Mines and Plinko — the grid-shaped games. */

/* -------------------------------------------------------------------------- */
/* Mines                                                                       */
/* -------------------------------------------------------------------------- */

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
    <div className="flex h-full flex-col justify-center gap-6">
      <div className="mx-auto grid w-full max-w-[380px] grid-cols-5 gap-2">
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
        <div className="mx-auto w-full max-w-sm space-y-3">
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
        <div className="mx-auto w-full max-w-sm">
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

/* -------------------------------------------------------------------------- */
/* Plinko                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * ============================================================================
 * PEGS, BALL AND MULTIPLIERS SHARE ONE COORDINATE SYSTEM. THEY HAVE TO.
 * ============================================================================
 *
 * The multipliers used to be their own flex row: a different max width, a
 * different item width and `flex-wrap`, sitting under a peg field with a fixed
 * 12px pitch. Nothing related the two, so the bucket that lit up was never the
 * one under the slot the ball fell into — and at 16 rows the strip wrapped onto
 * a second line and stopped resembling a plinko board at all.
 *
 * The fix is not to nudge a margin until it looks right at one row count. It is
 * to derive every x position in the game from ONE pitch:
 *
 *   - peg row `r` holds `r + 2` pegs, so the last row holds `rows + 1` — the
 *     same count as the buckets, which is why they can line up at all;
 *   - anything at index `i` in a row of `n` sits `(i - (n - 1) / 2)` pitches
 *     from the centre line;
 *   - the ball after `s` hops has gone right `hops` times, so it rides index
 *     `hops` of the row it is entering.
 *
 * Every number below comes from those three facts, and the board is exactly as
 * wide as its widest row, so `justify-center` puts every row and the bucket
 * strip on the same centre line.
 */
const PEG = 6;
const ROW_PITCH = 16;

/** Wide enough to read a multiplier, narrow enough that 17 buckets still fit. */
function pitchFor(rows: number): number {
  if (rows >= 15) return 24;
  if (rows >= 13) return 27;
  return 30;
}

export function PlinkoBoard({ result, input, setInput, busy }: BoardProps) {
  const rows = (input.rows as number) ?? 12;
  const risk = (input.risk as "low" | "medium" | "high") ?? "medium";

  useEffect(() => {
    if (input.rows === undefined) setInput({ rows: 12, risk: "medium" });
  }, [input.rows, setInput]);

  const table = (result?.detail.table as number[] | undefined) ?? null;
  const bucket = (result?.detail.bucket as number | undefined) ?? null;
  const path = (result?.detail.path as number[] | undefined) ?? null;

  // On a phone the widest boards don't fit, and then everything moves closer together.
  const frame = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
    observer.observe(frame.current!);
    return () => observer.disconnect();
  }, []);

  const pitch = Math.min(pitchFor(rows), Math.floor(room / (rows + 1)));
  const width = (rows + 1) * pitch;

  /**
   * Which row the ball has reached.
   *
   * ==========================================================================
   * THE BALL IS REPLAYING THE SERVER'S PATH, NOT FINDING ITS OWN.
   * ==========================================================================
   *
   * `path` is a list of left/right steps that came back with the bet, already
   * decided and already verifiable against the seed. Nothing here simulates
   * physics or picks a bucket — a client-side simulation would eventually
   * disagree with the server about where the ball landed, and then the honest
   * number and the drawn one would be different.
   *
   * The count runs one step PAST the peg rows: that last step drops the ball
   * off the final row into its bucket. Without it the ball stopped a row early
   * and the multiplier lit up with nothing above it.
   */
  const [step, setStep] = useState(0);
  const settled = !path || step >= path.length;

  useEffect(() => {
    if (!path) return;

    setStep(0);
    const timer = setInterval(() => {
      setStep((current) => {
        if (current >= path.length) {
          clearInterval(timer);
          return current;
        }
        return current + 1;
      });
    }, 80);

    return () => clearInterval(timer);
  }, [result?.betId]);

  const hopsBy = (upto: number) =>
    path ? path.slice(0, upto).reduce((sum, hop) => sum + hop, 0) : 0;

  /**
   * The ball's offset from the centre line, in pixels.
   *
   * On the way down it rides index `hops` of the row it is entering, which
   * holds `at + 2` pegs. On the final step it is not on a peg row at all — it
   * is in bucket `hops`, one of `rows + 1`. That is a different centring, and
   * the reason this is not one expression.
   */
  const ballX = (at: number) => {
    const hops = hopsBy(at);
    return at >= rows ? (hops - rows / 2) * pitch : (hops - (at + 1) / 2) * pitch;
  };

  return (
    <div ref={frame} className="flex h-full flex-col justify-center gap-4">
      <div className="mx-auto" style={{ width }}>
        <div className="relative flex flex-col items-center" style={{ gap: ROW_PITCH - PEG }}>
          {/*
            THE BALL IS ONE ELEMENT THAT MOVES, NOT A PEG THAT LIGHTS UP.
            ==================================================================
            Highlighting a different peg each tick is the easy version and it
            reads as a strobe: the ball is never between two pegs, so the eye
            sees a sequence of jumps rather than a fall. This is a single
            absolutely positioned dot whose transform is transitioned, so the
            browser interpolates the movement on the compositor.
          */}
          {path ? (
            <span
              className="pointer-events-none absolute left-1/2 top-0 z-10 rounded-full bg-coral shadow-lg shadow-coral/60 will-change-transform"
              style={{
                width: PEG * 2,
                height: PEG * 2,
                marginLeft: -PEG,
                marginTop: -PEG / 2,
                transform: `translate(${ballX(step)}px, ${step * ROW_PITCH}px)`,
                transition: "transform 80ms linear, opacity 160ms ease 120ms",
                opacity: settled ? 0 : 1,
              }}
            />
          ) : null}

          {Array.from({ length: rows }).map((_, row) => {
            // How far right the ball had gone by the time it reached this row.
            const offset = path ? hopsBy(row) : null;

            // Rows the ball has not reached yet stay blank, so the route is
            // revealed rather than shown all at once.
            const reached = offset !== null && row <= step;

            return (
              <div
                key={row}
                className="flex justify-center"
                style={{ gap: pitch - PEG, height: PEG }}
              >
                {Array.from({ length: row + 2 }).map((_, peg) => (
                  <span
                    key={peg}
                    className={cn(
                      "rounded-full transition-colors duration-150",
                      reached && peg === offset ? "bg-coral/45" : "bg-mist",
                    )}
                    style={{ width: PEG, height: PEG }}
                  />
                ))}
              </div>
            );
          })}
        </div>

        {/* Same width, same centre line, same pitch as the peg rows above — so
            bucket `i` sits directly under landing slot `i`, and the ball comes
            to rest on the one that lights up. */}
        {table ? (
          <div className="mt-2 flex justify-center" style={{ gap: 2 }}>
            {table.map((value, index) => (
              <span
                key={index}
                className={cn(
                  "tnum inline-flex items-center justify-center rounded-md py-1 text-center font-black leading-none transition-all",
                  rows >= 15 ? "text-[8px]" : "text-[9px]",
                  index === bucket && settled
                    ? "animate-pop bg-sunshine text-ink"
                    : value >= 2
                      ? "bg-grass/15 text-grass"
                      : value >= 1
                        ? "bg-mist text-ink-soft"
                        : "bg-berry/12 text-berry/80",
                )}
                style={{ width: pitch - 2 }}
              >
                {value}&#215;
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mx-auto w-full max-w-sm space-y-3">
        <div className="flex gap-2">
          {(["low", "medium", "high"] as const).map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              onClick={() => setInput({ rows, risk: value })}
              className={cn(
                "flex-1 rounded-lg border py-2 text-xs font-bold capitalize transition-colors",
                risk === value
                  ? "border-coral/60 bg-coral/15 text-coral"
                  : "border-line bg-sand/40 text-ink-faint hover:text-ink",
              )}
            >
              {value}
            </button>
          ))}
        </div>

        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Rows: <span className="tnum text-ink">{rows}</span>
          </span>
          <input
            type="range"
            min={8}
            max={16}
            value={rows}
            disabled={busy}
            onChange={(event) => setInput({ rows: Number(event.target.value), risk })}
            className="w-full accent-coral"
          />
        </label>
      </div>
    </div>
  );
}
