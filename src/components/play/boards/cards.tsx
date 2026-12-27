"use client";

import { useEffect, useState } from "react";

import type { BoardProps } from "@/components/play/solo-game";
import { Icon } from "@/components/icons";
import {
  Badge,
  Button,
  cardKey,
  Chips,
  dealDelay,
  Multiplier,
  PlayingCard,
} from "@/components/ui";
import { cn } from "@/lib/utils";

/** The card games: Blackjack, Jacks or Better, Hi-Lo, Baccarat. */

/* -------------------------------------------------------------------------- */
/* Blackjack                                                                   */
/* -------------------------------------------------------------------------- */

type BjHand = {
  cards: number[];
  total: number;
  soft: boolean;
  busted: boolean;
  blackjack: boolean;
  stake: number;
  doubled: boolean;
  stood: boolean;
  surrendered: boolean;
};

export function BlackjackBoard({ result, round, busy, act }: BoardProps) {
  const state = round?.state as
    | {
        dealer: number[];
        dealerTotal: number;
        holeHidden: boolean;
        hands: BjHand[];
        active: number;
        phase: string;
        can: Record<string, boolean>;
      }
    | undefined;

  const settled = result?.detail as
    | {
        dealer: number[];
        dealerTotal: number;
        hands: Array<{ cards: number[]; total: number; outcome: string; returned: number }>;
        dealerBusted: boolean;
      }
    | undefined;

  const dealer = state?.dealer ?? settled?.dealer ?? [];
  const dealerTotal = state?.dealerTotal ?? settled?.dealerTotal ?? 0;
  const holeHidden = state?.holeHidden ?? false;

  return (
    <div className="flex h-full flex-col justify-between gap-8">
      {/* ---------------------------------------------------------- dealer */}
      <div className="text-center">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-faint">
          Dealer {dealer.length > 0 ? `· ${dealerTotal}${holeHidden ? "+" : ""}` : ""}
        </p>
        <div className="flex justify-center gap-2">
          {dealer.map((card, index) => (
            <PlayingCard
                key={cardKey(index, card)}
                card={card}
                dealt
                style={{ animationDelay: dealDelay(index) }}
              />
          ))}
          {holeHidden ? <PlayingCard key="hole" card={0} hidden dealt /> : null}
          {dealer.length === 0 ? (
            <>
              <PlayingCard card={null} />
              <PlayingCard card={null} />
            </>
          ) : null}
        </div>
        {settled?.dealerBusted ? <Badge tone="grass" className="mt-2">Dealer bust</Badge> : null}
      </div>

      {/* ----------------------------------------------------------- player */}
      <div className="flex flex-wrap items-start justify-center gap-6">
        {(state?.hands ?? []).map((hand, index) => (
          <div
            key={index}
            className={cn(
              "rounded-xl p-3 transition-all",
              state?.active === index && !round?.done
                ? "bg-sea/8 ring-2 ring-sea/50"
                : "opacity-80",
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
              {hand.soft && !hand.busted ? <span className="text-ink-faint"> soft</span> : null}
              {hand.busted ? <span className="text-berry"> bust</span> : null}
              {hand.blackjack ? <span className="text-sunshine"> blackjack</span> : null}
            </p>
            <p className="text-center text-[11px] text-ink-faint">
              <Chips credits={hand.stake} />
              {hand.doubled ? " · doubled" : ""}
            </p>
          </div>
        ))}

        {settled?.hands.map((hand, index) => (
          <div key={index} className="rounded-xl p-3">
            <div className="flex justify-center gap-2">
              {hand.cards.map((card, cardIndex) => (
                <PlayingCard key={cardKey(cardIndex, card)} card={card} />
              ))}
            </div>
            <p className="mt-2 text-center text-sm font-black">
              {hand.total}{" "}
              <span
                className={cn(
                  hand.outcome === "win" || hand.outcome === "blackjack"
                    ? "text-grass"
                    : hand.outcome === "push"
                      ? "text-ink-soft"
                      : "text-berry",
                )}
              >
                {hand.outcome}
              </span>
            </p>
          </div>
        ))}

        {!state && !settled ? (
          <div className="flex gap-2">
            <PlayingCard card={null} />
            <PlayingCard card={null} />
          </div>
        ) : null}
      </div>

      {/* ---------------------------------------------------------- actions */}
      <div className="mx-auto w-full max-w-md">
        {state?.phase === "insurance" ? (
          <div className="space-y-2">
            <p className="text-center text-xs font-bold text-sunshine">
              Dealer shows an ace. Insurance costs half your bet and pays 2:1.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => act({ action: "insurance", take: false })}>
                No thanks
              </Button>
              <Button variant="cash" disabled={busy} onClick={() => act({ action: "insurance", take: true })}>
                Take insurance
              </Button>
            </div>
          </div>
        ) : round ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Button variant="ghost" disabled={busy || !state?.can.hit} onClick={() => act({ action: "hit" })}>
              Hit
            </Button>
            <Button variant="ghost" disabled={busy || !state?.can.stand} onClick={() => act({ action: "stand" })}>
              Stand
            </Button>
            <Button variant="ghost" disabled={busy || !state?.can.double} onClick={() => act({ action: "double" })}>
              Double
            </Button>
            <Button variant="ghost" disabled={busy || !state?.can.split} onClick={() => act({ action: "split" })}>
              Split
            </Button>
            <Button
              variant="danger"
              disabled={busy || !state?.can.surrender}
              onClick={() => act({ action: "surrender" })}
            >
              Surrender
            </Button>
          </div>
        ) : (
          <p className="text-center text-xs text-ink-faint">
            Six decks · dealer stands on all 17s · blackjack pays 3:2 · late surrender
          </p>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Jacks or Better                                                             */
/* -------------------------------------------------------------------------- */

export function VideoPokerBoard({ result, round, busy, act }: BoardProps) {
  const [held, setHeld] = useState<boolean[]>([false, false, false, false, false]);

  const state = round?.state as
    | { hand: number[]; drawn: boolean; paytable: Array<{ key: string; label: string; pays: number }> }
    | undefined;

  const settled = result?.detail as
    | { hand: number[]; dealt: number[]; held: boolean[]; categoryLabel: string }
    | undefined;

  // A new deal must clear the holds, or the previous hand's choices carry over
  // onto five different cards.
  useEffect(() => {
    if (state && !state.drawn) setHeld([false, false, false, false, false]);
  }, [state?.hand?.join(","), state?.drawn]);

  const cards = state?.hand ?? settled?.hand ?? [];
  const paytable = state?.paytable ?? null;

  return (
    <div className="flex h-full flex-col justify-center gap-6">
      {paytable ? (
        <div className="mx-auto w-full max-w-md overflow-hidden rounded-xl border border-line">
          {paytable.map((row) => (
            <div
              key={row.key}
              className={cn(
                "flex justify-between px-3 py-1 text-xs",
                settled?.categoryLabel === row.label ? "bg-sunshine/20 font-black text-sunshine" : "text-ink-soft",
              )}
            >
              <span>{row.label}</span>
              <span className="tnum font-bold">{row.pays}×</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="flex justify-center gap-2">
        {(cards.length > 0 ? cards : [null, null, null, null, null]).map((card, index) => (
          <button
            key={index}
            type="button"
            disabled={busy || !round || state?.drawn}
            onClick={() => setHeld((current) => current.map((v, i) => (i === index ? !v : v)))}
            className={cn(
              "relative transition-transform",
              round && !state?.drawn ? "hover:-translate-y-1" : "",
            )}
          >
            <PlayingCard card={card} size="lg" dealt />
            {held[index] && round ? (
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-sunshine px-1.5 py-0.5 text-[9px] font-black uppercase text-ink">
                Held
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {round ? (
        <div className="mx-auto w-full max-w-sm">
          <Button variant="bet" className="w-full py-3" disabled={busy} onClick={() => act({ action: "draw", hold: held })}>
            Draw {held.filter(Boolean).length === 5 ? "(hold all)" : `(${5 - held.filter(Boolean).length} new)`}
          </Button>
          <p className="mt-2 text-center text-[11px] text-ink-faint">Tap cards to hold them.</p>
        </div>
      ) : settled ? (
        <p className="text-center text-sm font-black text-sunshine">{settled.categoryLabel}</p>
      ) : (
        <p className="text-center text-xs text-ink-faint">9/6 paytable — the good one.</p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Hi-Lo                                                                       */
/* -------------------------------------------------------------------------- */

export function HiLoBoard({ result, round, busy, act }: BoardProps) {
  const state = round?.state as
    | {
        current: number;
        multiplier: number;
        history: Array<{ card: number; won: boolean }>;
        odds: {
          hi: { count: number; chance: number; multiplier: number };
          lo: { count: number; chance: number; multiplier: number };
          remaining: number;
        };
      }
    | undefined;

  const settled = result?.detail as
    | { finalCard: number; history: Array<{ card: number; won: boolean }>; busted: boolean }
    | undefined;

  const current = state?.current ?? settled?.finalCard ?? null;
  const history = state?.history ?? settled?.history ?? [];

  return (
    <div className="flex h-full flex-col justify-center gap-6">
      <div className="text-center">
        <PlayingCard card={current} size="lg" className="mx-auto" dealt />
        {round ? (
          <p className="mt-3">
            <Multiplier value={state?.multiplier ?? 1} className="text-2xl" />
          </p>
        ) : null}
      </div>

      {history.length > 0 ? (
        <div className="flex flex-wrap justify-center gap-1">
          {history.slice(-14).map((entry, index) => (
            <PlayingCard
              key={index}
              card={entry.card}
              size="sm"
              className={entry.won ? "" : "opacity-50 ring-2 ring-berry"}
            />
          ))}
        </div>
      ) : null}

      {round && state ? (
        <div className="mx-auto w-full max-w-md space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="ghost"
              className="flex-col py-3"
              disabled={busy || state.odds.hi.multiplier <= 0}
              onClick={() => act({ action: "guess", direction: "hi" })}
            >
              <span className="inline-flex items-center gap-1"><Icon name="caretUp" size={16} /> Higher or same</span>
              <span className="tnum text-[11px] font-normal text-ink-faint">
                {state.odds.hi.multiplier.toFixed(2)}× · {(state.odds.hi.chance * 100).toFixed(1)}%
              </span>
            </Button>
            <Button
              variant="ghost"
              className="flex-col py-3"
              disabled={busy || state.odds.lo.multiplier <= 0}
              onClick={() => act({ action: "guess", direction: "lo" })}
            >
              <span className="inline-flex items-center gap-1"><Icon name="caretDown" size={16} /> Lower or same</span>
              <span className="tnum text-[11px] font-normal text-ink-faint">
                {state.odds.lo.multiplier.toFixed(2)}× · {(state.odds.lo.chance * 100).toFixed(1)}%
              </span>
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" disabled={busy} onClick={() => act({ action: "skip" })}>
              Skip card (free)
            </Button>
            <Button
              variant="cash"
              disabled={busy || history.length === 0}
              onClick={() => act({ action: "cashout" })}
            >
              Cash out {(round.cashout ?? 1).toFixed(2)}×
            </Button>
          </div>

          {/* The odds are computed from what is actually left in the deck, so
              the count is real information rather than decoration. */}
          <p className="text-center text-[11px] text-ink-faint">
            {state.odds.remaining} cards left in the deck
          </p>
        </div>
      ) : (
        <p className="text-center text-xs text-ink-faint">
          Odds are priced off the cards remaining, so counting works here.
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Baccarat                                                                    */
/* -------------------------------------------------------------------------- */

const BACCARAT_BETS = [
  { key: "player", label: "Player", pays: "2×", tone: "sea" },
  { key: "banker", label: "Banker", pays: "1.95×", tone: "sunshine" },
  { key: "tie", label: "Tie", pays: "9×", tone: "berry" },
  { key: "playerPair", label: "P Pair", pays: "12×", tone: "neutral" },
  { key: "bankerPair", label: "B Pair", pays: "12×", tone: "neutral" },
] as const;

export function BaccaratBoard({ result, input, setInput, busy, stake }: BoardProps) {
  const bets = (input.bets as Record<string, number>) ?? {};

  useEffect(() => {
    if (input.bets === undefined) setInput({ bets: {} });
  }, [input.bets, setInput]);

  const detail = result?.detail as
    | {
        player: number[];
        banker: number[];
        playerTotal: number;
        bankerTotal: number;
        outcome: string;
      }
    | undefined;

  const place = (key: string) => {
    const unit = Math.max(1, Math.floor(stake || 100));
    setInput({ bets: { ...bets, [key]: (bets[key] ?? 0) + unit } });
  };

  return (
    <div className="flex h-full flex-col justify-center gap-8">
      <div className="grid grid-cols-2 gap-8">
        <div className="text-center">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-sea">
            Player {detail ? `· ${detail.playerTotal}` : ""}
          </p>
          <div className="flex justify-center gap-1.5">
            {(detail?.player ?? [null, null]).map((card, index) => (
              <PlayingCard
                key={cardKey(index, card)}
                card={card}
                dealt
                style={{ animationDelay: dealDelay(index) }}
              />
            ))}
          </div>
        </div>
        <div className="text-center">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-sunshine">
            Banker {detail ? `· ${detail.bankerTotal}` : ""}
          </p>
          <div className="flex justify-center gap-1.5">
            {(detail?.banker ?? [null, null]).map((card, index) => (
              <PlayingCard
                key={cardKey(index, card)}
                card={card}
                dealt
                style={{ animationDelay: dealDelay(index) }}
              />
            ))}
          </div>
        </div>
      </div>

      {detail ? (
        <p className="text-center text-lg font-black capitalize text-ink">{detail.outcome} wins</p>
      ) : null}

      <div className="mx-auto w-full max-w-lg">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {BACCARAT_BETS.map((bet) => (
            <button
              key={bet.key}
              type="button"
              disabled={busy}
              onClick={() => place(bet.key)}
              className={cn(
                "rounded-xl border px-2 py-3 text-center transition-colors",
                bets[bet.key]
                  ? "border-sunshine/60 bg-sunshine/12"
                  : "border-line bg-sand/40 hover:border-line-strong",
              )}
            >
              <p className="text-xs font-black text-ink">{bet.label}</p>
              <p className="text-[10px] text-ink-faint">{bet.pays}</p>
              {bets[bet.key] ? (
                <p className="mt-1 text-[11px] font-bold text-sunshine">
                  <Chips credits={bets[bet.key]} compact />
                </p>
              ) : null}
            </button>
          ))}
        </div>

        {Object.keys(bets).length > 0 ? (
          <button
            type="button"
            onClick={() => setInput({ bets: {} })}
            disabled={busy}
            className="mt-2 w-full rounded-lg border border-line bg-mist py-1.5 text-xs font-bold text-ink-soft hover:text-ink"
          >
            Clear bets
          </button>
        ) : (
          <p className="mt-2 text-center text-[11px] text-ink-faint">
            Tap a box to add your bet amount to it. The stake box sets the chip size.
          </p>
        )}
      </div>
    </div>
  );
}
