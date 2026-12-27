"use client";

import { ChipStack } from "@/components/live/chip-stack";
import { Avatar, cardKey, Chips, PlayingCard } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * The poker felt: an oval table with seats around the rim and each player's
 * committed chips sitting in front of them.
 *
 * ============================================================================
 * SEATS ARE PLACED ON AN ELLIPSE, AND THE FALLBACK IS A LIST, NOT A SQUASH.
 * ============================================================================
 *
 * This replaces a responsive grid of seat cards. The grid was legible and told
 * you nothing: it could not show who was next to whom, where the button was
 * relative to the blinds, or how the betting was travelling round the table —
 * all of which are things a poker player reads from the shape.
 *
 * The ellipse is computed rather than hardcoded so any seat count from two to
 * nine lands evenly. Seat 0 sits at the bottom centre, and the ROTATION below
 * puts the viewer's own seat there: a real player is always at the near edge
 * looking across, and a table where you are inexplicably at the top right is
 * disorienting in a way that is hard to name but immediate to feel.
 *
 * Below `sm` the ellipse collapses to a stacked list. An oval squeezed into
 * 380px overlaps its own seats and becomes unreadable — the previous grid was
 * right about that much.
 */

export type FeltSeat = {
  index: number;
  userId: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  stack: number;
  bet: number;
  folded: boolean;
  allIn: boolean;
  lastAction: string | null;
  leaving: boolean;
  inHand: boolean;
  cardCount: number;
  cards: number[] | null;
  hand: string | null;
};

export function PokerFelt({
  seats,
  button,
  actor,
  phase,
  board,
  pot,
  meId,
  winners,
  canSit,
  onSit,
}: {
  seats: Array<FeltSeat | null>;
  button: number;
  actor: number | null;
  phase: string;
  board: number[];
  pot: number;
  meId: string | undefined;
  /** Seats that won the hand that just ended. */
  winners: Set<number>;
  canSit: boolean;
  onSit: (seatIndex: number) => void;
}) {
  const count = seats.length;

  // Put the viewer at the bottom of the table.
  const mySeatIndex = seats.findIndex((seat) => seat?.userId === meId);
  const rotation = mySeatIndex >= 0 ? mySeatIndex : 0;

  const phaseLabel: Record<string, string> = {
    waiting: "Waiting for players",
    preflop: "Before the flop",
    flop: "Flop",
    turn: "Turn",
    river: "River",
    runout: "All in",
    showdown: "Showdown",
  };

  const position = (index: number) => {
    // Rotate so `rotation` lands at the bottom centre, then walk clockwise.
    const slot = (index - rotation + count) % count;
    const angle = (slot / count) * Math.PI * 2 + Math.PI / 2;

    // A wider-than-tall ellipse, inset so seats sit ON the rail rather than
    // outside the felt.
    return {
      left: 50 + Math.cos(angle) * 41,
      top: 50 + Math.sin(angle) * 38,
    };
  };

  // A plain function, not a component. A component defined in here is a new type on every render,
  // so React threw every seat away and dealt all the cards again with each message.
  const renderSeat = (seat: FeltSeat | null, index: number) => {
    const isActor = actor === index;
    const isMe = seat?.userId === meId;

    if (!seat) {
      return (
        <button
          type="button"
          disabled={!canSit}
          onClick={() => onSit(index)}
          className="w-[112px] rounded-xl border-2 border-dashed border-line bg-paper/70 py-3 text-xs font-bold text-ink-faint backdrop-blur transition-colors hover:border-sea hover:text-sea disabled:opacity-40"
        >
          Sit here
        </button>
      );
    }

    return (
      <div
        className={cn(
          "felt-piece w-[120px] rounded-xl border-2 bg-paper/95 p-1.5 backdrop-blur transition-all",
          winners.has(index)
            ? "border-grass ring-2 ring-grass"
            : isActor
            ? "border-sea ring-2 ring-sea"
            : seat.folded
              ? "border-line/50 opacity-45"
              : "border-line",
          isMe && !isActor && !winners.has(index) && "ring-2 ring-sunshine",
        )}
      >
        <div className="flex items-center gap-1.5">
          <Avatar
            name={seat.username}
            hue={seat.avatarHue}
            avatarKey={seat.avatarKey}
            size={24}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold leading-tight text-ink">
              {seat.username}
            </p>
            <Chips credits={seat.stack} compact className="text-[11px] text-ink" />
          </div>
          {button === index ? (
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-ink bg-paper text-[8px] font-black text-ink">
              D
            </span>
          ) : null}
        </div>

        <div className="mt-1 flex min-h-12 justify-center gap-1">
          {seat.cards
            ? seat.cards.map((card, i) => (
                <PlayingCard
                  key={cardKey(i, card)}
                  card={card}
                  size="sm"
                  dealt
                  className={seat.folded ? "opacity-50" : undefined}
                />
              ))
            : seat.cardCount > 0 && !seat.folded
              ? Array.from({ length: seat.cardCount }).map((_, i) => (
                  <PlayingCard key={i} card={0} hidden size="sm" />
                ))
              : null}
        </div>

        <p
          className={cn(
            "mt-0.5 min-h-4 truncate text-center text-[11px] font-black capitalize",
            winners.has(index) ? "text-grass" : "text-ink-soft",
          )}
        >
          {seat.leaving
            ? "leaving"
            : (seat.hand ?? (seat.allIn ? "all in" : seat.folded ? "folded" : seat.lastAction))}
        </p>
      </div>
    );
  };

  return (
    <>
      {/* ------------------------------------------------------ the oval ---- */}
      <div className="relative hidden aspect-[16/10] w-full sm:block">
        {/*
          THE TABLE, IN FOUR LAYERS. See the .felt-* rules in globals.css.
          ==================================================================
          Rail, then the felt dropped inside it, then the nap, then the
          betting ring. They are separate elements rather than one box because
          each carries a different shadow, and a single element can only have
          one inset shadow stack — which is exactly why the flat version could
          not be made to look like anything but a green oval with a border.
        */}
        <div className="felt-rail absolute inset-0 rounded-[50%]" />
        <div className="felt-surface absolute inset-[9px] rounded-[50%]" />
        <div className="felt-nap pointer-events-none absolute inset-[9px] rounded-[50%] opacity-70" />
        <div className="felt-ring pointer-events-none absolute inset-[14%] rounded-[50%]" />

        {/* Board and pot, dead centre. */}
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/70 [text-shadow:0_1px_2px_rgba(0,0,0,.6)]">
            {phaseLabel[phase] ?? phase}
          </p>

          <div className="flex gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <PlayingCard
                key={cardKey(i, board[i] ?? null)}
                card={board[i] ?? null}
                dealt={board[i] !== undefined}
                className={board[i] !== undefined ? "felt-piece" : undefined}
              />
            ))}
          </div>

          {pot > 0 ? (
            <span className="felt-piece flex items-center gap-2 rounded-full border-2 border-sunshine/50 bg-black/35 px-3 py-1 backdrop-blur-[2px]">
              <ChipStack credits={pot} showAmount={false} size={16} />
              <span className="tnum text-sm font-black text-white">
                <Chips credits={pot} compact />
              </span>
            </span>
          ) : null}
        </div>

        {/* Seats on the rim, each with the chips they have pushed forward. */}
        {seats.map((seat, index) => {
          const { left, top } = position(index);

          return (
            <div key={index}>
              <div
                className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${left}%`, top: `${top}%` }}
              >
                {renderSeat(seat, index)}
              </div>

              {/* The bet sits between the player and the middle, as on a real table. */}
              {seat && seat.bet > 0 ? (
                <span
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${50 + (left - 50) * 0.56}%`, top: `${50 + (top - 50) * 0.5}%` }}
                >
                  <ChipStack credits={seat.bet} size={18} amountClassName="text-white" />
                </span>
              ) : null}
            </div>
          );
        })}
      </div>

      {/* ------------------------------------------------- the phone list ---- */}
      {/* An oval at 380px overlaps its own seats. A list is not as evocative and
          is far more usable, which is the right trade on the screen where most
          of the play happens. */}
      <div className="sm:hidden">
        <div className="mb-3 rounded-2xl border-4 border-sunshine-deep/70 bg-table-green p-4 text-center">
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/60">
            {phaseLabel[phase] ?? phase}
          </p>
          <div className="flex justify-center gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <PlayingCard key={cardKey(i, board[i] ?? null)} card={board[i] ?? null} dealt={board[i] !== undefined} />
            ))}
          </div>
          {pot > 0 ? (
            <p className="mt-2 text-sm font-black text-white">
              Pot <Chips credits={pot} compact />
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {seats.map((seat, index) => (
            <div key={index} className="flex items-center gap-2">
              {renderSeat(seat, index)}
              {seat && seat.bet > 0 ? <ChipStack credits={seat.bet} size={16} /> : null}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
