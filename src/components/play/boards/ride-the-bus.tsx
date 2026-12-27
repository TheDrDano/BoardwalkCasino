"use client";

import { Icon } from "@/components/icons";
import type { BoardProps } from "@/components/play/solo-game";
import { Button, Felt, Multiplier, PlayingCard } from "@/components/ui";
import { cn } from "@/lib/utils";

/** The four rungs, in order. */
const STAGES = [
  { key: "colour", label: "Red or black?" },
  { key: "highlow", label: "Higher or lower?" },
  { key: "inout", label: "Inside or outside?" },
  { key: "suit", label: "Which suit?" },
] as const;

const SUIT_LABEL = ["Spades", "Hearts", "Diamonds", "Clubs"];
const SUIT_ICON = ["spade", "heart", "diamond", "club"] as const;

type Option = { key: string; count: number; multiplier: number };
type Odds = { stage: string; total: number; options: Option[] };

type State = {
  drawn: number[];
  stage: number;
  stageName: string | null;
  multiplier: number;
  history: Array<{ stage: string; pick: string; card: number; won: boolean }>;
  busted: boolean;
  odds: Odds | null;
};

export function RideTheBusBoard({ result, revealing, round, busy, act }: BoardProps) {
  const state = round?.state as State | undefined;
  const settled = result?.detail as
    { drawn: number[]; history: State["history"]; busted: boolean; stagesCleared: number } | undefined;

  const drawn = state?.drawn ?? settled?.drawn ?? [];
  const history = state?.history ?? settled?.history ?? [];
  // The last card of a lost ride stays neutral until it has been turned over.
  const cleared = state ? state.stage : revealing ? 0 : (settled?.stagesCleared ?? 0);
  const odds = state?.odds ?? null;

  /** Renders one answer button with its true count and price. */
  const Option = ({
    option,
    label,
    icon,
    tone,
  }: {
    option: Option | undefined;
    label: string;
    icon?: (typeof SUIT_ICON)[number];
    tone?: "red" | "black";
  }) => (
    <Button
      variant="ghost"
      className="h-auto flex-col gap-0.5 py-3"
      // Never disabled for having no cards behind it — the count is right
      // there on the button, so it is the player's call.
      disabled={busy || !option}
      onClick={() =>
        act({
          action: odds!.stage,
          pick: odds!.stage === "suit" ? Number(option!.key) : option!.key,
        })
      }
    >
      <span
        className={cn(
          "inline-flex items-center gap-1.5 font-black",
          tone === "red" && "text-table-red",
          tone === "black" && "text-ink",
        )}
      >
        {icon ? <Icon name={icon} size={16} /> : null}
        {label}
      </span>
      <span
        className={cn(
          "tnum text-[11px] font-normal",
          option && option.count === 0 ? "text-berry" : "text-ink-faint",
        )}
      >
        {!option
          ? "-"
          : option.count === 0
            ? "no cards left"
            : `${option.multiplier.toFixed(2)}x on ${option.count}`}
      </span>
    </Button>
  );

  return (
    <div className="flex min-h-[420px] flex-1 flex-col gap-4">
      <Felt className="justify-evenly gap-3 p-4">
        {/* ------------------------------------------------------- the ladder */}
        <div className="flex justify-center gap-1.5">
          {STAGES.map((s, index) => {
            const done = index < cleared;
            const current = index === cleared && Boolean(round);
            const lost = !round && !revealing && Boolean(settled?.busted) && index === cleared;

            return (
              <div
                key={s.key}
                className={cn(
                  "min-w-0 flex-1 rounded-lg border-2 px-1 py-1.5 text-center transition-colors sm:px-2",
                  lost
                    ? "border-coral bg-coral/30"
                    : done
                      ? "border-sunshine bg-sunshine/25"
                      : current
                        ? "border-white bg-white/20"
                        : "border-white/20 bg-black/12",
                )}
              >
                <p className="text-[10px] font-black uppercase tracking-wide text-white/65">{index + 1}</p>
                <p className="text-[11px] font-bold leading-tight">{s.label}</p>
              </div>
            );
          })}
        </div>

        {/* -------------------------------------------------------- the cards */}
        <div className="flex justify-center gap-2">
          {[0, 1, 2, 3].map((index) => (
            <PlayingCard
              key={`${index}:${drawn[index] ?? "slot"}`}
              card={drawn[index] ?? null}
              size="lg"
              dealt={drawn[index] !== undefined}
            />
          ))}
        </div>

        {round ? (
          <p className="text-center">
            <Multiplier value={state?.multiplier ?? 1} className="text-3xl text-white!" />
          </p>
        ) : null}
      </Felt>

      {/* ------------------------------------------------------ the answers */}
      <div className="mx-auto w-full max-w-md space-y-3">
        {round && odds ? (
          <>
            {odds.stage === "colour" ? (
              <div className="grid grid-cols-2 gap-2">
                <Option option={odds.options[0]} label="Red" tone="red" icon="heart" />
                <Option option={odds.options[1]} label="Black" tone="black" icon="spade" />
              </div>
            ) : null}

            {odds.stage === "highlow" ? (
              <div className="grid grid-cols-2 gap-2">
                <Option option={odds.options[0]} label="Higher" icon={undefined} />
                <Option option={odds.options[1]} label="Lower" icon={undefined} />
              </div>
            ) : null}

            {odds.stage === "inout" ? (
              <div className="grid grid-cols-2 gap-2">
                <Option option={odds.options[0]} label="Inside" />
                <Option option={odds.options[1]} label="Outside" />
              </div>
            ) : null}

            {odds.stage === "suit" ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {odds.options.map((option, suit) => (
                  <Option
                    key={option.key}
                    option={option}
                    label={SUIT_LABEL[suit]}
                    icon={SUIT_ICON[suit]}
                    tone={suit === 1 || suit === 2 ? "red" : "black"}
                  />
                ))}
              </div>
            ) : null}

            <Button
              variant="cash"
              className="w-full py-3"
              disabled={busy || history.length === 0}
              onClick={() => act({ action: "cashout" })}
            >
              Bank {(round.cashout ?? 1).toFixed(2)}x
            </Button>

            {/* The counts on each button are the real remaining deck, so the
                percentages a player works out from them are exactly true. */}
            <p className="text-center text-[11px] text-ink-faint">
              {odds.total} cards left. Equal ranks lose on stages two and three.
            </p>
          </>
        ) : revealing ? null : settled ? (
          <p className={cn("text-center text-lg font-black", settled.busted ? "text-berry" : "text-grass")}>
            {settled.busted
              ? `Thrown off at question ${settled.stagesCleared + 1}`
              : `Banked after ${settled.stagesCleared} of 4`}
          </p>
        ) : (
          <p className="text-center text-xs leading-relaxed text-ink-faint">
            Four questions, each one compounding. Bank after any of them, or push on — one wrong answer ends
            the ride.
          </p>
        )}
      </div>
    </div>
  );
}
