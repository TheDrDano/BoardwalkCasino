"use client";

import { RouletteFelt, type Spot } from "@/components/play/roulette-felt";
import { RouletteWheel } from "@/components/play/roulette-wheel";
import { ROULETTE_SPIN_MS, type BoardProps } from "@/components/play/solo-game";
import { Button, Chips } from "@/components/ui";
import { addChip, liftChip } from "@/lib/layout-bets";
import { totalStaked, type RouletteBet } from "@shared/roulette.mjs";

/** Roulette, played by putting chips on a layout. */
export function RouletteBoard({ result, revealing, input, setInput, busy, stake }: BoardProps) {
  const bets = (input.bets as RouletteBet[]) ?? [];
  const pocket = (result?.detail as { pocket: number } | undefined)?.pocket ?? null;
  const set = (next: RouletteBet[]) => setInput({ bets: next });

  return (
    <div className="flex h-full flex-col justify-center gap-5">
      <RouletteWheel
        spin={
          result && pocket !== null
            ? { id: result.betId, pocket, durationMs: ROULETTE_SPIN_MS }
            : null
        }
        size={270}
      />

      <RouletteFelt
        bets={bets}
        winner={revealing ? null : pocket}
        disabled={busy}
        onAdd={(spot: Spot) => set(addChip(bets, spot, stake))}
        onRemove={(spot: Spot) => set(liftChip(bets, spot, stake))}
      />

      <div className="mx-auto flex w-full max-w-[760px] flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-bold text-ink-soft">
          On the table: <Chips credits={totalStaked(bets)} className="text-ink" />
        </p>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-xs"
            disabled={busy || bets.length === 0}
            onClick={() => set(bets.map((bet) => ({ ...bet, amount: bet.amount * 2 })))}
          >
            Double
          </Button>
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-xs"
            disabled={busy || bets.length === 0}
            onClick={() => set(liftChip(bets, bets[bets.length - 1], stake))}
          >
            Undo
          </Button>
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-xs"
            disabled={busy || bets.length === 0}
            onClick={() => set([])}
          >
            Clear
          </Button>
        </div>
      </div>

      <p className="text-center text-xs text-ink-faint">
        Click to add a chip and right-click to take one off. Click a line between numbers for a
        split, corner, street or six line.
      </p>
    </div>
  );
}
