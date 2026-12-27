"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { CARD_MS, type BoardProps } from "@/components/play/solo-game";
import { Badge, Button, cardKey, Chips, dealDelay, Multiplier, PlayingCard } from "@/components/ui";
import { cn } from "@/lib/utils";
import { handValue } from "@shared/cards.mjs";
import { PAYTABLE } from "@shared/video-poker.mjs";

/** The card games: Blackjack, Jacks or Better, Hi-Lo and Baccarat. */

/**
 * Counts up from `from` to `to`, one step every CARD_MS, each time `id` changes.
 * This is what deals cards one by one after the server has already settled the round.
 */
function useCountUp(id: string | undefined, from: number, to: number): number {
  const [state, setState] = useState({ id, shown: to });
  const shown = state.id === id ? state.shown : from;

  useEffect(() => {
    if (id === undefined) return;
    setState({ id, shown: from });
    const timer = setInterval(() => {
      setState((current) => {
        if (current.shown >= to) clearInterval(timer);
        return { id, shown: Math.min(to, current.shown + 1) };
      });
    }, CARD_MS);
    return () => clearInterval(timer);
    // `from` and `to` belong to `id` and can't change without it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return shown;
}

/* -------------------------------------------------------------------------- */
/* Blackjack                                                                   */
/* -------------------------------------------------------------------------- */

type BjHand = {
  cards: number[];
  total: number;
  stake: number;
  doubled: boolean;
  soft?: boolean;
  busted?: boolean;
  blackjack?: boolean;
  /** Only once the round is settled. */
  outcome?: string;
  returned?: number;
};

const OUTCOMES: Record<string, { label: string; tone: string }> = {
  blackjack: { label: "Blackjack!", tone: "text-grass" },
  win: { label: "Win", tone: "text-grass" },
  push: { label: "Push", tone: "text-ink-soft" },
  lose: { label: "Lose", tone: "text-berry" },
  bust: { label: "Bust", tone: "text-berry" },
  surrender: { label: "Surrendered", tone: "text-berry" },
};

export function BlackjackBoard({ result, revealing, round, busy, act, balance }: BoardProps) {
  const state = round?.state as
    | {
        dealer: number[];
        hands: BjHand[];
        active: number;
        phase: string;
        insurance: number;
        can: Record<string, boolean>;
      }
    | undefined;
  const settled = result?.detail as
    | { dealer: number[]; hands: BjHand[]; insurance: number; insuranceWon: boolean }
    | undefined;

  // After the round is settled the dealer still turns the hole card and draws one at a time.
  const revealed = useCountUp(result?.betId, 1, settled?.dealer.length ?? 0);
  const dealer = state?.dealer ?? settled?.dealer.slice(0, revealed) ?? [];
  const holeHidden = dealer.length === 1;
  const dealerValue = handValue(dealer);

  // One list for both phases, so cards already on the table stay put when the round settles.
  const hands = state?.hands ?? settled?.hands ?? [];
  const active = state ? hands[state.active] : undefined;
  const canCover = Boolean(active && balance >= active.stake);

  return (
    <div className="flex h-full min-h-[400px] flex-col justify-between gap-6">
      <div className="text-center">
        <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-faint">
          Dealer{dealer.length > 0 ? ` · ${dealerValue.total}${holeHidden ? " + ?" : ""}` : ""}
          {dealerValue.busted ? <span className="text-grass"> · bust</span> : null}
          {dealerValue.blackjack ? <span className="text-berry"> · blackjack</span> : null}
        </p>
        <div className="flex min-h-20 justify-center gap-2">
          {dealer.map((card, index) => (
            <PlayingCard key={cardKey(index, card)} card={card} dealt />
          ))}
          {holeHidden ? <PlayingCard key="hole" card={0} hidden dealt /> : null}
          {dealer.length === 0 ? (
            <>
              <PlayingCard card={null} />
              <PlayingCard card={null} />
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-center gap-4">
        {hands.map((hand, index) => {
          const outcome = !revealing && hand.outcome ? OUTCOMES[hand.outcome] : null;
          const isActive = state?.phase === "player" && state.active === index;

          return (
            <div
              key={index}
              className={cn(
                "rounded-xl p-3 transition-colors",
                isActive && "bg-sea/8 ring-2 ring-sea/50",
                state && !isActive && hands.length > 1 && "opacity-60",
              )}
            >
              <div className="flex justify-center gap-2">
                {hand.cards.map((card, cardIndex) => (
                  <PlayingCard
                    key={cardKey(cardIndex, card)}
                    card={card}
                    dealt
                    style={{ animationDelay: dealDelay(cardIndex) }}
                  />
                ))}
              </div>
              <p className="mt-2 text-center text-sm font-black text-ink">
                {hand.total}
                {hand.soft && !hand.busted && hand.total !== 21 ? (
                  <span className="text-ink-faint"> soft</span>
                ) : null}
                {outcome ? <span className={outcome.tone}> · {outcome.label}</span> : null}
              </p>
              <p className="text-center text-xs text-ink-faint">
                <Chips credits={hand.stake} />
                {hand.doubled ? " · doubled" : ""}
              </p>
            </div>
          );
        })}

        {hands.length === 0 ? (
          <div className="flex gap-2 p-3">
            <PlayingCard card={null} />
            <PlayingCard card={null} />
          </div>
        ) : null}
      </div>

      <div className="mx-auto w-full max-w-lg space-y-2">
        {settled && settled.insurance > 0 && !state && !revealing ? (
          <p className="text-center text-xs font-bold text-ink-soft">
            Insurance {settled.insuranceWon ? "paid 2 to 1" : "lost"}: <Chips credits={settled.insurance} />
          </p>
        ) : null}

        {state?.phase === "insurance" ? (
          <>
            <p className="text-center text-sm font-bold text-ink">
              The dealer shows an ace. Insurance costs half your bet and pays 2 to 1.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => act({ action: "insurance", take: false })}>
                No thanks
              </Button>
              <Button
                variant="cash"
                disabled={busy || balance < Math.floor(hands[0].stake / 2)}
                onClick={() => act({ action: "insurance", take: true })}
              >
                Insure for {Math.floor(hands[0].stake / 2)}
              </Button>
            </div>
          </>
        ) : state ? (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Button variant="bet" disabled={busy || !state.can.hit} onClick={() => act({ action: "hit" })}>
                Hit
              </Button>
              <Button variant="primary" disabled={busy || !state.can.stand} onClick={() => act({ action: "stand" })}>
                Stand
              </Button>
              <Button
                variant="ghost"
                disabled={busy || !state.can.double || !canCover}
                onClick={() => act({ action: "double" })}
              >
                Double
              </Button>
              <Button
                variant="ghost"
                disabled={busy || !state.can.split || !canCover}
                onClick={() => act({ action: "split" })}
              >
                Split
              </Button>
              <Button
                variant="ghost"
                disabled={busy || !state.can.surrender}
                onClick={() => act({ action: "surrender" })}
              >
                Surrender
              </Button>
            </div>
            {state.can.double && !canCover ? (
              <p className="text-center text-xs text-ink-faint">
                Doubling needs another <Chips credits={active?.stake ?? 0} />.
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-center text-xs text-ink-faint">
            Six decks. The dealer stands on all 17s, and blackjack pays 3 to 2.
          </p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Jacks or Better                                                             */
/* -------------------------------------------------------------------------- */

const NONE = [false, false, false, false, false];

export function VideoPokerBoard({ result, revealing, round, busy, act }: BoardProps) {
  const [held, setHeld] = useState<boolean[]>(NONE);

  const state = round?.state as { hand: number[] } | undefined;
  const settled = result?.detail as
    | { hand: number[]; held: boolean[]; category: string | null; categoryLabel: string }
    | undefined;

  // A new deal clears the holds, or the last hand's choices land on five different cards.
  const dealt = state?.hand.join(",");
  useEffect(() => {
    if (dealt) setHeld(NONE);
  }, [dealt]);

  const cards: Array<number | null> = state?.hand ?? settled?.hand ?? [null, null, null, null, null];
  const keeping = state ? held : (settled?.held ?? NONE);
  const winning = !state && settled && !revealing ? settled.category : null;
  const drawing = 5 - held.filter(Boolean).length;

  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <div className="mx-auto w-full max-w-md overflow-hidden rounded-xl border border-line">
        {PAYTABLE.map((row) => (
          <div
            key={row.key}
            className={cn(
              "flex justify-between px-3 py-1 text-xs",
              winning === row.key ? "bg-grass font-black text-white" : "text-ink-soft",
            )}
          >
            <span>{row.label}</span>
            <span className="tnum font-bold">{row.pays}×</span>
          </div>
        ))}
      </div>

      <div className="flex justify-center gap-1.5 sm:gap-2">
        {cards.map((card, index) => (
          <button
            key={index}
            type="button"
            disabled={busy || !state}
            aria-pressed={state ? held[index] : undefined}
            onClick={() => setHeld((current) => current.map((v, i) => (i === index ? !v : v)))}
            className={cn(
              "rounded-lg pb-1 transition-transform disabled:cursor-default",
              state && "enabled:hover:-translate-y-1",
              state && held[index] && "-translate-y-2",
            )}
          >
            <PlayingCard
              key={cardKey(index, card)}
              card={card}
              size="lg"
              dealt
              className={cn("max-sm:h-24 max-sm:w-16", keeping[index] && "ring-3 ring-sunshine")}
              // Held cards don't move; the new ones arrive one after the other.
              style={{ animationDelay: `${index * 60}ms` }}
            />
            <span
              className={cn(
                "mt-1.5 block text-center text-[11px] font-black uppercase",
                keeping[index] ? "text-ink" : "text-transparent",
              )}
            >
              Held
            </span>
          </button>
        ))}
      </div>

      <div className="mx-auto min-h-20 w-full max-w-sm text-center">
        {state ? (
          <>
            <Button
              variant="bet"
              className="w-full py-3"
              disabled={busy}
              onClick={() => act({ action: "draw", hold: held })}
            >
              {drawing === 0 ? "Keep all five" : `Draw ${drawing} new`}
            </Button>
            <p className="mt-2 text-xs text-ink-faint">Tap the cards you want to keep.</p>
          </>
        ) : settled && !revealing ? (
          <p className={cn("text-xl font-black", winning ? "text-grass" : "text-ink-soft")}>
            {settled.categoryLabel}
          </p>
        ) : !settled ? (
          <p className="text-xs text-ink-faint">A pair of jacks or better pays.</p>
        ) : null}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Hi-Lo                                                                       */
/* -------------------------------------------------------------------------- */

type HiLoStep = { card: number; direction: "hi" | "lo" | "skip"; won: boolean };

export function HiLoBoard({ result, revealing, round, busy, act }: BoardProps) {
  const state = round?.state as
    | {
        current: number;
        multiplier: number;
        history: HiLoStep[];
        canSkip: boolean;
        odds: {
          hi: { chance: number; multiplier: number };
          lo: { chance: number; multiplier: number };
          remaining: number;
        };
      }
    | undefined;
  const settled = result?.detail as
    | { finalCard: number; history: HiLoStep[]; busted: boolean; multiplier: number }
    | undefined;

  const current = state?.current ?? settled?.finalCard ?? null;
  const history = state?.history ?? settled?.history ?? [];
  const lost = Boolean(!state && settled?.busted && !revealing);

  const guess = (direction: "hi" | "lo", label: string, icon: "caretUp" | "caretDown") => {
    const odds = state!.odds[direction];
    return (
      <Button
        variant="ghost"
        className="flex-col gap-0.5 py-3"
        disabled={busy || odds.multiplier <= 0}
        onClick={() => act({ action: "guess", direction })}
      >
        <span className="inline-flex items-center gap-1">
          <Icon name={icon} size={16} /> {label}
        </span>
        <span className="tnum text-xs font-normal text-ink-faint">
          {odds.multiplier <= 0
            ? "no cards left"
            : `${odds.multiplier.toFixed(2)}× · ${(odds.chance * 100).toFixed(1)}%`}
        </span>
      </Button>
    );
  };

  return (
    <div className="flex h-full min-h-[380px] flex-col justify-center gap-6">
      <div className="text-center">
        <PlayingCard
          key={`${history.length}:${current}`}
          card={current}
          size="lg"
          className={cn("mx-auto", lost && "ring-4 ring-berry")}
          dealt
        />
        <p className="mt-3 min-h-8">
          {state ? <Multiplier value={state.multiplier} className="text-2xl" /> : null}
          {!state && settled && !revealing ? (
            <span className={cn("text-xl font-black", lost ? "text-berry" : "text-grass")}>
              {lost ? "Wrong call" : `Cashed out at ${settled.multiplier.toFixed(2)}×`}
            </span>
          ) : null}
        </p>
      </div>

      {history.length > 0 ? (
        <div className="flex flex-wrap justify-center gap-1" aria-label="Cards so far">
          {history.slice(-14).map((entry, index) => (
            <span key={index} className="text-center">
              <PlayingCard
                card={entry.card}
                size="sm"
                className={cn(!entry.won && !revealing && "ring-2 ring-berry", entry.direction === "skip" && "opacity-50")}
              />
              <span className="text-[10px] font-bold text-ink-faint">
                {entry.direction === "hi" ? "higher" : entry.direction === "lo" ? "lower" : "skip"}
              </span>
            </span>
          ))}
        </div>
      ) : null}

      {state ? (
        <div className="mx-auto w-full max-w-md space-y-2">
          <div className="grid grid-cols-2 gap-2">
            {guess("hi", "Higher or same", "caretUp")}
            {guess("lo", "Lower or same", "caretDown")}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" disabled={busy || !state.canSkip} onClick={() => act({ action: "skip" })}>
              Skip card
            </Button>
            <Button
              variant="cash"
              disabled={busy || round?.cashout === undefined}
              onClick={() => act({ action: "cashout" })}
            >
              Cash out {(round?.cashout ?? 1).toFixed(2)}×
            </Button>
          </div>
          <p className="text-center text-xs text-ink-faint">
            {state.odds.remaining} cards left in the deck
          </p>
        </div>
      ) : (
        <p className="text-center text-xs text-ink-faint">
          The odds come from the cards still in the deck, so counting works here.
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Baccarat                                                                    */
/* -------------------------------------------------------------------------- */

const BACCARAT_BETS = [
  { key: "player", label: "Player", pays: "1 to 1" },
  { key: "tie", label: "Tie", pays: "8 to 1" },
  { key: "banker", label: "Banker", pays: "0.95 to 1" },
  { key: "playerPair", label: "Player pair", pays: "11 to 1" },
  { key: "bankerPair", label: "Banker pair", pays: "11 to 1" },
] as const;

export function BaccaratBoard({ result, revealing, input, setInput, busy, stake }: BoardProps) {
  const bets = (input.bets as Record<string, number>) ?? {};
  const detail = result?.detail as
    | {
        player: number[];
        banker: number[];
        playerTotal: number;
        bankerTotal: number;
        outcome: "player" | "banker" | "tie";
        playerPair: boolean;
        bankerPair: boolean;
      }
    | undefined;

  // Dealt in turn: player, banker, player, banker, then the third cards.
  const count = (detail?.player.length ?? 0) + (detail?.banker.length ?? 0);
  const shown = useCountUp(result?.betId, 0, count);
  const playerThird = detail?.player.length === 3;
  const visible = (side: "player" | "banker", index: number) => {
    const turn =
      index < 2 ? index * 2 + (side === "banker" ? 1 : 0) : side === "banker" && playerThird ? 5 : 4;
    return turn < shown;
  };

  const over = detail && !revealing;
  const won = (key: string) =>
    Boolean(
      over &&
        (key === detail.outcome ||
          (key === "playerPair" && detail.playerPair) ||
          (key === "bankerPair" && detail.bankerPair)),
    );

  const change = (key: string, by: number) => {
    const next = { ...bets, [key]: Math.max(0, (bets[key] ?? 0) + by) };
    if (next[key] === 0) delete next[key];
    setInput({ bets: next });
  };

  const side = (name: "player" | "banker", label: string) => (
    <div
      className={cn(
        "rounded-2xl p-4 text-center transition-colors",
        over && detail.outcome === name && "bg-grass-wash ring-2 ring-grass",
      )}
    >
      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-ink-soft">
        {label}
        {over ? ` · ${detail[`${name}Total`]}` : ""}
      </p>
      <div className="flex min-h-20 justify-center gap-1.5">
        {(detail?.[name] ?? [null, null]).map((card, index) =>
          card === null || visible(name, index) ? (
            <PlayingCard key={cardKey(index, card, result?.betId)} card={card} dealt />
          ) : index < 2 ? (
            <PlayingCard key={`empty${index}`} card={null} />
          ) : null,
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <div className="mx-auto grid w-full max-w-xl grid-cols-2 gap-4">
        {side("player", "Player")}
        {side("banker", "Banker")}
      </div>

      <p className="min-h-7 text-center text-lg font-black text-ink">
        {over ? (detail.outcome === "tie" ? "Tie" : `${detail.outcome === "player" ? "Player" : "Banker"} wins`) : ""}
      </p>

      <div className="mx-auto w-full max-w-xl">
        <div className="grid grid-cols-6 gap-2">
          {BACCARAT_BETS.map((bet, index) => (
            <button
              key={bet.key}
              type="button"
              disabled={busy}
              onClick={() => change(bet.key, stake)}
              onContextMenu={(event) => {
                event.preventDefault();
                if (!busy) change(bet.key, -stake);
              }}
              className={cn(
                "min-h-20 rounded-xl border-2 px-2 py-2.5 text-center transition-colors",
                index < 3 ? "col-span-2" : "col-span-3",
                bets[bet.key] ? "border-sunshine bg-sunshine-wash" : "border-line bg-paper enabled:hover:border-line-strong",
                won(bet.key) && "border-grass bg-grass-wash",
              )}
            >
              <span className="block text-sm font-black text-ink">{bet.label}</span>
              <span className="block text-[11px] text-ink-faint">{bet.pays}</span>
              <span className="mt-1 block min-h-4 text-xs font-bold text-ink">
                {bets[bet.key] ? <Chips credits={bets[bet.key]} /> : null}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-xs text-ink-faint">Click a box to add a chip and right-click to take one off.</p>
          <Button
            variant="ghost"
            className="px-3 py-1.5 text-xs"
            disabled={busy || Object.keys(bets).length === 0}
            onClick={() => setInput({ bets: {} })}
          >
            Clear
          </Button>
        </div>
      </div>
    </div>
  );
}
