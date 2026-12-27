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

  const actions = [
    { label: "Double", run: () => set(bets.map((bet) => ({ ...bet, amount: bet.amount * 2 }))) },
    { label: "Undo", run: () => set(liftChip(bets, bets[bets.length - 1], stake)) },
    { label: "Clear", run: () => set([]) },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* With room to spare, the wheel gets its neighbour, and the layout the whole width. */}
      <div className="flex flex-col items-center gap-4 group-data-wide/fit:mx-auto group-data-wide/fit:w-[730px] group-data-wide/fit:flex-row group-data-wide/fit:gap-10">
        <RouletteWheel
          spin={
            result && pocket !== null
              ? { id: result.betId, pocket, durationMs: ROULETTE_SPIN_MS }
              : null
          }
          className="w-[min(100%,330px)]"
        />

        <div className="w-full flex-1 space-y-3 max-sm:order-last">
          <div className="rounded-2xl border border-line bg-sand/50 px-4 py-3 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">On the table</p>
            <Chips credits={totalStaked(bets)} className="text-2xl font-black text-ink" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {actions.map((action) => (
              <Button
                key={action.label}
                variant="ghost"
                className="px-2 py-2.5 text-sm"
                disabled={busy || bets.length === 0}
                onClick={action.run}
              >
                {action.label}
              </Button>
            ))}
          </div>
          <p className="text-center text-xs leading-relaxed text-ink-faint">
            Click to add a chip and right-click to take one off. Click a line between numbers for a
            split, corner, street or six line.
          </p>
        </div>
      </div>

      <RouletteFelt
        bets={bets}
        winner={revealing ? null : pocket}
        disabled={busy}
        onAdd={(spot: Spot) => set(addChip(bets, spot, stake))}
        onRemove={(spot: Spot) => set(liftChip(bets, spot, stake))}
      />
    </div>
  );
}
