"use client";

import { useEffect, useState } from "react";

import type { BoardProps } from "@/components/play/solo-game";
import { ScratchPanel } from "@/components/play/scratch-panel";
import { Icon, type IconName } from "@/components/icons";
import { Button, Chips, Multiplier } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * The boards whose whole interface is one control: Dice, Limbo,
 * Coin Flip and Scratch Card.
 */

/* -------------------------------------------------------------------------- */
/* Dice                                                                        */
/* -------------------------------------------------------------------------- */

export function DiceBoard({ result, input, setInput, busy }: BoardProps) {
  const target = (input.target as number) ?? 50;
  const direction = (input.direction as "under" | "over") ?? "under";

  // Seed the input on mount so the first bet does not post an empty object and
  // fail validation.
  useEffect(() => {
    if (input.target === undefined) setInput({ target: 50, direction: "under" });
  }, [input.target, setInput]);

  const winning = direction === "under" ? target * 100 : 10_000 - target * 100 - 1;
  const chance = (winning / 10_000) * 100;
  const payout = winning > 0 ? Math.floor((10_000 / winning) * 0.99 * 100) / 100 : 0;

  const roll = (result?.detail.roll as number | undefined) ?? null;
  const won = result?.detail.won as boolean | undefined;

  return (
    <div className="flex h-full flex-col justify-center gap-8">
      <div className="text-center">
        <p
          className={cn(
            "tnum text-7xl font-black tabular-nums transition-colors sm:text-8xl",
            roll === null ? "text-rail" : won ? "text-grass sign-text" : "text-berry",
          )}
        >
          {roll === null ? "00.00" : roll.toFixed(2)}
        </p>
      </div>

      {/* The slider track doubles as the odds display: the coloured span IS the
          winning range, so the bet is legible without reading the numbers. */}
      <div className="px-2">
        <div className="relative h-3 rounded-full bg-berry/25">
          <div
            className="absolute inset-y-0 rounded-full bg-grass/70"
            style={
              direction === "under"
                ? { left: 0, width: `${target}%` }
                : { left: `${target}%`, right: 0 }
            }
          />
          {roll !== null ? (
            <div
              className="absolute -top-1.5 h-6 w-1 -translate-x-1/2 rounded-full bg-paper shadow-lg"
              style={{ left: `${roll}%` }}
            />
          ) : null}
        </div>

        <input
          type="range"
          min={1}
          max={98}
          step={0.01}
          value={target}
          disabled={busy}
          onChange={(event) => setInput({ ...input, target: Number(event.target.value), direction })}
          className="mt-3 w-full accent-coral"
          aria-label="Target number"
        />

        <div className="mt-1 flex justify-between text-[11px] font-bold text-ink-faint">
          <span>0</span>
          <span>50</span>
          <span>100</span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            setInput({ ...input, target, direction: direction === "under" ? "over" : "under" })
          }
          className="rounded-xl border border-line bg-mist px-3 py-2.5 text-sm font-bold text-ink transition-colors hover:border-line-strong disabled:opacity-50"
        >
          <span className="inline-flex items-center gap-1.5">Roll {direction} <Icon name="swap" size={15} /></span>
        </button>

        <div className="rounded-xl border border-line bg-sand/40 px-3 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Win chance</p>
          <p className="tnum font-black text-ink">{chance.toFixed(2)}%</p>
        </div>

        <div className="rounded-xl border border-line bg-sand/40 px-3 py-2 text-center">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Payout</p>
          <p className="tnum font-black text-sunshine-deep">{payout.toFixed(2)}×</p>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Limbo                                                                       */
/* -------------------------------------------------------------------------- */

export function LimboBoard({ result, input, setInput, busy }: BoardProps) {
  const target = (input.target as number) ?? 2;

  useEffect(() => {
    if (input.target === undefined) setInput({ target: 2 });
  }, [input.target, setInput]);

  const roll = (result?.detail.roll as number | undefined) ?? null;
  const won = result?.detail.won as boolean | undefined;
  const chance = (100 / target) * 0.99;

  return (
    <div className="flex h-full flex-col justify-center gap-8">
      <div className="text-center">
        <p
          className={cn(
            "tnum text-7xl font-black sm:text-8xl",
            roll === null ? "text-rail" : won ? "text-grass sign-text" : "text-berry",
          )}
        >
          {roll === null ? "0.00" : roll.toFixed(2)}
          <span className="text-4xl">×</span>
        </p>
      </div>

      <div className="mx-auto w-full max-w-sm space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
            Target multiplier
          </span>
          <input
            type="number"
            min={1.01}
            max={1_000_000}
            step={0.01}
            value={target}
            disabled={busy}
            onChange={(event) =>
              setInput({ target: Math.max(1.01, Number(event.target.value) || 1.01) })
            }
            className="tnum w-full rounded-xl border border-line bg-sand/70 px-3 py-3 text-center text-2xl font-black outline-none focus:border-sea/60"
          />
        </label>

        <div className="flex gap-2">
          {[1.5, 2, 5, 10, 100].map((value) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              onClick={() => setInput({ target: value })}
              className={cn(
                "tnum flex-1 rounded-lg border py-1.5 text-xs font-bold transition-colors",
                target === value
                  ? "border-coral/60 bg-coral/15 text-coral"
                  : "border-line bg-sand/40 text-ink-faint hover:text-ink",
              )}
            >
              {value}×
            </button>
          ))}
        </div>

        <p className="text-center text-xs font-bold text-ink-faint">
          Win chance <span className="tnum text-ink">{chance.toFixed(4)}%</span>
        </p>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Coin Flip                                                                   */
/* -------------------------------------------------------------------------- */

export function CoinflipBoard({ result, round, input, setInput, busy, act }: BoardProps) {
  const side = (input.side as "heads" | "tails") ?? "heads";

  useEffect(() => {
    if (input.side === undefined) setInput({ side: "heads" });
  }, [input.side, setInput]);

  const state = round?.state as
    | {
        flips: Array<{ called: string; result: string; won: boolean; multiplier: number }>;
        multiplier: number;
        next: number;
        streak: number;
      }
    | undefined;

  // While a streak is open the round carries the flips; once it settles they
  // come back on the result instead.
  const shown =
    state?.flips ?? ((result?.detail.flips as Array<{ result: string; won: boolean }>) ?? []);

  const latest = shown.length > 0 ? shown[shown.length - 1] : null;

  /**
   * Turn the coin over whenever a new flip lands.
   *
   * ============================================================================
   * THE FACE IS SET FROM THE SERVER'S ANSWER BEFORE THE ANIMATION EVEN STARTS.
   * ============================================================================
   *
   * The coin is not deciding anything as it turns, and this deliberately does
   * not pretend otherwise — the result is already on screen underneath, the
   * spin is just how long the eye takes to accept it. Keying the animation on
   * the flip COUNT rather than a timer means a fast player who calls three in a
   * row gets three distinct turns instead of one that keeps restarting.
   */
  const [flipKey, setFlipKey] = useState(0);

  useEffect(() => {
    if (shown.length === 0) return;
    setFlipKey(shown.length);
  }, [shown.length]);

  return (
    <div className="flex h-full flex-col justify-center gap-8">
      <div className="text-center">
        {/* `key` restarts the animation on every flip — without it React
            reuses the element and the CSS animation never replays. */}
        {/* PERSPECTIVE IS NOT OPTIONAL on the wrapper: a rotateY with no
            perspective projects orthographically, so the coin reads as being
            squashed horizontally rather than turning over. */}
        <div className="mx-auto w-32" style={{ perspective: "600px" }}>
          <div
            key={flipKey}
            className={cn(
              "flex h-32 w-32 items-center justify-center rounded-full border-4 border-sunshine/40 bg-gradient-to-br from-sunshine/25 to-sunshine-deep/10 text-6xl",
              flipKey > 0 && "animate-coin-flip will-change-transform",
            )}
            style={{ transformStyle: "preserve-3d", backfaceVisibility: "hidden" }}
          >
            <Icon
              name={latest?.result === "heads" ? "crown" : "coin"}
              size={56}
              className="text-sunshine-deep"
            />
          </div>
        </div>

        {round ? (
          <p className="mt-4">
            <Multiplier value={state?.multiplier ?? 1} className="text-3xl" />
            <span className="ml-2 text-sm font-bold text-ink-faint">
              streak {state?.streak ?? 0}
            </span>
          </p>
        ) : null}
      </div>

      {shown.length > 0 ? (
        <div className="flex flex-wrap justify-center gap-1.5">
          {shown.map((flip, index) => (
            <span
              key={index}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full text-sm",
                flip.won ? "bg-grass/20 ring-1 ring-grass/40" : "bg-berry/20 ring-1 ring-berry/40",
              )}
            >
              <Icon name={flip.result === "heads" ? "crown" : "coin"} size={16} />
            </span>
          ))}
        </div>
      ) : null}

      <div className="mx-auto w-full max-w-sm space-y-3">
        {round ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => act({ action: "flip", side: "heads" })}
                className="py-3"
              >
                <Icon name="crown" size={18} /> Heads
              </Button>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => act({ action: "flip", side: "tails" })}
                className="py-3"
              >
                <Icon name="coin" size={18} /> Tails
              </Button>
            </div>
            <Button
              variant="cash"
              className="w-full py-3"
              disabled={busy}
              onClick={() => act({ action: "cashout" })}
            >
              Cash out {(state?.multiplier ?? 1).toFixed(2)}×
            </Button>
            <p className="text-center text-xs text-ink-faint">
              Next flip pays{" "}
              <span className="tnum font-bold text-sunshine-deep">
                {(state?.next ?? 1.98).toFixed(2)}×
              </span>
            </p>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {(["heads", "tails"] as const).map((value) => (
              <button
                key={value}
                type="button"
                disabled={busy}
                onClick={() => setInput({ side: value })}
                className={cn(
                  "rounded-xl border py-4 text-sm font-black capitalize transition-colors",
                  side === value
                    ? "border-sunshine/60 bg-sunshine/15 text-sunshine-deep"
                    : "border-line bg-sand/40 text-ink-faint hover:text-ink",
                )}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Icon name={value === "heads" ? "crown" : "coin"} size={18} />
                  {value === "heads" ? "Heads" : "Tails"}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Scratch Card                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Symbol key -> icon. The server sends keys only; presentation lives here.
 *
 * MUST COVER EVERY KEY IN src/server/games/scratch.ts. When the symbol table
 * was widened from seven to ten, this map was not — and `coin`, `ticket` and
 * `grape` silently rendered as question marks on a third of all panels. The
 * fallback is deliberate (a missing icon should not crash a card mid-reveal),
 * which is exactly why the gap was invisible.
 */
const SCRATCH_ICONS: Record<string, IconName> = {
  gem: "gem",
  crown: "crown",
  star: "star",
  bell: "bell",
  clover: "clover",
  coin: "coin",
  ticket: "ticket",
  cherry: "cherry",
  lemon: "lemon",
  grape: "grape",
};

export function ScratchBoard({ result, busy }: BoardProps) {
  const panels = (result?.detail.panels as string[] | undefined) ?? null;
  const winning = (result?.detail.winningPanels as number[] | undefined) ?? [];
  const winningSymbol = result?.detail.winningSymbol as string | null | undefined;

  /**
   * Which panels have been scratched open.
   *
   * The card is settled and paid the moment the bet returns — see the header on
   * ScratchPanel. This set only decides what is VISIBLE, so the result line
   * below stays hidden until the card has actually been uncovered; showing the
   * payout above nine unscratched panels would make the scratching pointless.
   */
  const [open, setOpen] = useState<Set<number>>(new Set());

  useEffect(() => {
    setOpen(new Set());
  }, [result?.betId]);

  const reveal = (index: number) =>
    setOpen((current) => {
      if (current.has(index)) return current;
      const next = new Set(current);
      next.add(index);
      return next;
    });

  const allOpen = !panels || open.size >= 9;

  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <div className="mx-auto grid w-full max-w-xs grid-cols-3 gap-2">
        {Array.from({ length: 9 }).map((_, index) => {
          const panel = panels?.[index];
          const isWinner = winning.includes(index);

          const scratched = open.has(index);

          return (
            <div
              key={index}
              className={cn(
                "relative flex aspect-square items-center justify-center overflow-hidden rounded-xl border text-4xl transition-all",
                panel
                  ? isWinner && scratched
                    ? "animate-pop border-sunshine/60 bg-sunshine/15"
                    : "border-line bg-sand/50"
                  : "border-line/50 bg-gradient-to-br from-rail to-felt",
                busy && "opacity-60",
              )}
            >
              {panel ? (
                <Icon name={SCRATCH_ICONS[panel] ?? "question"} size={34} />
              ) : (
                <Icon name="question" size={30} className="opacity-35" />
              )}

              {/* Only over a real card. Before the bet there is nothing under
                  the foil to find. */}
              {panel ? (
                <ScratchPanel
                  cleared={scratched}
                  disabled={busy}
                  onCleared={() => reveal(index)}
                />
              ) : null}
            </div>
          );
        })}
      </div>

      {/* The way out for anyone who does not want to scratch nine panels, or
          cannot drag accurately. The money is already theirs either way. */}
      {panels && !allOpen ? (
        <button
          type="button"
          onClick={() => setOpen(new Set([0, 1, 2, 3, 4, 5, 6, 7, 8]))}
          className="mx-auto text-xs font-bold text-ink-faint underline-offset-2 hover:text-ink hover:underline"
        >
          Reveal all
        </button>
      ) : null}

      {result && allOpen ? (
        <p className="text-center text-sm font-bold">
          {result.multiplier > 0 ? (
            <span className="text-sunshine-deep">
              <span className="inline-flex items-center gap-1.5">
                {result.detail.winningCount as number} ×
                <Icon name={SCRATCH_ICONS[winningSymbol ?? ""] ?? "question"} size={18} />
              </span>{" "}
              <Multiplier value={result.multiplier} />
            </span>
          ) : (
            <span className="text-ink-faint">No match. Try another card.</span>
          )}
        </p>
      ) : (
        <p className="text-center text-sm text-ink-faint">
          {panels ? "Scratch the panels." : "Match three or more to win."}
        </p>
      )}
    </div>
  );
}
