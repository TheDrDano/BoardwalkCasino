"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { useEffect, useState } from "react";

import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import {
  Avatar,
  Badge,
  Button,
  cardKey,
  Chips,
  dealDelay,
  Panel,
  PlayingCard,
  StakeInput,
} from "@/components/ui";
import { ChipStack } from "@/components/live/chip-stack";
import { JoinNotice, TimeBar, useCountdown, useUnlocked } from "@/components/live/live-ui";
import { TableChat } from "@/components/live/table-chat";
import { parseChips } from "@shared/chips.mjs";
import { cn } from "@/lib/utils";

/**
 * Live Blackjack — shared shoe, shared dealer, up to five seats.
 *
 * Unlike Hold'em every card here is public except the dealer's hole card, which
 * is hidden from everyone equally — so this table can take a single broadcast
 * payload rather than a per-recipient one.
 */

type Hand = {
  cards: number[];
  total: number;
  soft: boolean;
  busted: boolean;
  blackjack: boolean;
  bet: number;
  doubled: boolean;
  stood: boolean;
};

type Seat = {
  index: number;
  userId: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  bet: number;
  insurance: number;
  insuranceAnswered: boolean;
  leaving: boolean;
  hands: Hand[];
  result: { returned: number; staked: number; hands: Array<{ outcome: string }> } | null;
};

const PHASES: Record<string, string> = {
  waiting: "Waiting for players",
  betting: "Place your bets",
  dealing: "Dealing",
  insurance: "Insurance?",
  playing: "Players' turn",
  dealer: "Dealer's turn",
  settled: "Round over",
};

const OUTCOMES: Record<string, { label: string; tone: string }> = {
  blackjack: { label: "Blackjack!", tone: "text-grass" },
  win: { label: "Win", tone: "text-grass" },
  push: { label: "Push", tone: "text-ink-soft" },
  lose: { label: "Lose", tone: "text-berry" },
  bust: { label: "Bust", tone: "text-berry" },
};

type TableState = {
  tableId: string;
  name: string;
  minBet: number;
  maxBet: number;
  phase: string;
  endsIn: number | null;
  dealer: number[];
  dealerTotal: number;
  holeHidden: boolean;
  actor: { seat: number; hand: number } | null;
  shoe: { serverSeedHash: string; dealt: number; size: number; penetration: number; count: number };
  seats: Array<Seat | null>;
};

type TableSummary = {
  id: string;
  name: string;
  minBet: number;
  maxBet: number;
  maxSeats: number;
  seated: number;
};

export function LiveBlackjackGame({ signedIn }: { signedIn: boolean }) {
  const { send, me, balance, status } = useRealtime();

  const [tables, setTables] = useState<TableSummary[]>([]);
  const [tableId, setTableId] = useState<string | null>(null);
  const [state, setState] = useState<TableState | null>(null);
  const [stakeText, setStakeText] = useState("100");
  const [error, setError] = useState<string | null>(null);

  useChannel("lobby", (message: Message) => {
    if (message.t === "hello") {
      setTables(((message.tables as { blackjack: TableSummary[] })?.blackjack ?? []) as TableSummary[]);
    }
    if (message.t === "bj:tables") setTables(message.tables as TableSummary[]);
  });

  useChannel(tableId ? `bj:${tableId}` : null, (message: Message) => {
    if (message.t === "bj:state" && message.tableId === tableId) {
      setState(message as unknown as TableState);
    }
    if (message.t === "error") {
      setError(String(message.message));
      setTimeout(() => setError(null), 5_000);
    }
  });

  useEffect(() => {
    if (status === "open") send({ t: "bj:tables" });
  }, [status, send]);

  const mySeat = state?.seats.find((seat) => seat?.userId === me?.id) ?? null;
  const isMyTurn = Boolean(mySeat && state?.actor?.seat === mySeat.index);
  const myHand = isMyTurn && state?.actor ? mySeat?.hands[state.actor.hand] : null;

  const secondsLeft = useCountdown(state?.endsIn, state);
  const unlocked = useUnlocked("liveTables");
  const stake = parseChips(stakeText) ?? 0;

  if (!tableId) {
    return (
      <div className="mx-auto max-w-4xl px-3 py-6 sm:px-5">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
            <Icon name="arrowLeft" size={15} /> Lobby
          </Link>
          <Icon name="chips" size={26} className="text-coral" />
          <h1 className="text-xl font-black text-ink">Live Blackjack</h1>
          <Badge tone="berry">Live</Badge>
        </div>

        <JoinNotice feature="liveTables" what="Live Blackjack" />

        <p className="mb-4 text-sm text-ink-soft">
          Everyone plays from the same six decks, dealt until three quarters are gone. Counting
          works here, and the running count is on screen for everybody.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          {tables.length === 0 ? (
            <Panel className="text-center text-sm text-ink-faint sm:col-span-2">
              {status === "open" ? "No tables running." : "Connecting…"}
            </Panel>
          ) : (
            tables.map((table) => (
              <button
                key={table.id}
                type="button"
                onClick={() => setTableId(table.id)}
                className="panel p-4 text-left transition-all hover:-translate-y-0.5 hover:border-line-strong"
              >
                <div className="flex items-start justify-between">
                  <h2 className="text-base font-black text-ink">{table.name}</h2>
                  <Badge tone={table.seated > 0 ? "grass" : "neutral"}>
                    {table.seated}/{table.maxSeats}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-ink-faint">
                  <Chips credits={table.minBet} /> – <Chips credits={table.maxBet} />
                </p>
              </button>
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-3 py-5 sm:px-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setTableId(null);
            setState(null);
          }}
          className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink"
        >
          <Icon name="arrowLeft" size={15} /> Tables
        </button>
        <h1 className="text-lg font-black text-ink">{state?.name ?? "Table"}</h1>
        {state ? (
          <>
            <Badge tone="neutral">{PHASES[state.phase] ?? state.phase}</Badge>
            <Badge tone={state.shoe.count > 0 ? "grass" : "neutral"}>
              count {state.shoe.count > 0 ? `+${state.shoe.count}` : state.shoe.count}
            </Badge>
            <span className="text-xs text-ink-faint">
              shoe {state.shoe.penetration}% dealt
            </span>
          </>
        ) : null}
        {/* Always here, not only while you're waiting: you may want to leave on your own turn. */}
        {mySeat ? (
          <Button
            variant="ghost"
            className="ml-auto px-3 py-1.5 text-xs"
            disabled={mySeat.leaving}
            title="If you have a hand, it stands and is still paid."
            onClick={() => send({ t: "bj:stand", tableId })}
          >
            {mySeat.leaving ? "Leaving after this hand" : "Leave seat"}
          </Button>
        ) : null}
      </div>

      <JoinNotice feature="liveTables" what="Live Blackjack" />

      {/*
        A BLACKJACK TABLE IS A HALF-ROUND, NOT A RECTANGLE.
        ====================================================================
        This was a rounded rectangle with a vertical gradient running from
        washed-out felt to the page background -- the shape of a panel rather
        than of a table, with the dealer standing at the flat top edge of a
        card.

        The real shape is a half-round: the dealer at the straight edge, the
        players around the curve. The layers are the same four as the poker
        oval (see the .felt-* rules in globals.css) and only the radius
        differs, so both tables are lit by the same rules and read as
        furniture from the same room.
      */}
      <div className="relative mb-4 overflow-hidden rounded-t-[3rem] rounded-b-[14rem] p-4 sm:p-8">
        <div className="felt-rail absolute inset-0 rounded-t-[3rem] rounded-b-[14rem]" />
        <div className="felt-surface absolute inset-[10px] rounded-t-[2.6rem] rounded-b-[13rem]" />
        <div className="felt-nap pointer-events-none absolute inset-[10px] rounded-t-[2.6rem] rounded-b-[13rem] opacity-70" />
        {/* The insurance line, where it sits on a real table: an arc in front
            of the dealer, not a border around the whole surface. */}
        <div className="felt-ring pointer-events-none absolute inset-x-[12%] top-[30%] bottom-[14%] rounded-b-[11rem] rounded-t-[2rem]" />

        <div className="relative">
        <div className="mb-8 text-center">
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-white/70 [text-shadow:0_1px_2px_rgba(0,0,0,.6)]">
            Dealer {state && state.dealer.length > 0 ? `· ${state.dealerTotal}${state.holeHidden ? "+" : ""}` : ""}
          </p>
          <div className="flex justify-center gap-2">
            {state?.dealer.map((card, index) => (
              <PlayingCard
                key={cardKey(index, card)}
                card={card}
                dealt
                className="felt-piece"
                style={{ animationDelay: dealDelay(index) }}
              />
            ))}
            {/* Keyed, and keyed as the slot it occupies. Unkeyed it was matched
                positionally against the dealer's real cards, so turning the
                hole card over reused the face-down node for the face-up card
                instead of mounting one — the reveal did not animate and the
                cards beside it twitched as the row re-centred. */}
            {state?.holeHidden && state.dealer.length > 0 ? (
              <PlayingCard key="hole" card={0} hidden dealt className="felt-piece" />
            ) : null}
            {!state?.dealer.length ? (
              <>
                <PlayingCard card={null} />
                <PlayingCard card={null} />
              </>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {state?.seats.map((seat, index) => {
            const isActor = state.actor?.seat === index;
            const isMe = seat?.userId === me?.id;

            if (!seat) {
              return (
                <button
                  key={index}
                  type="button"
                  disabled={!signedIn || !unlocked || Boolean(mySeat)}
                  onClick={() => send({ t: "bj:sit", tableId, seat: index })}
                  className="min-h-32 rounded-xl border-2 border-dashed border-white/40 bg-black/15 text-sm font-bold text-white transition-colors enabled:hover:border-sunshine enabled:hover:text-sunshine disabled:cursor-default disabled:opacity-50"
                >
                  {mySeat || !unlocked ? "Empty" : "Sit here"}
                </button>
              );
            }

            return (
              <div
                key={index}
                className={cn(
                  "felt-piece rounded-xl border-2 p-2.5 backdrop-blur-[2px]",
                  isActor ? "border-sea bg-paper ring-2 ring-sea" : "border-line bg-paper/95",
                  isMe && !isActor && "ring-2 ring-sunshine",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <Avatar name={seat.username} hue={seat.avatarHue} avatarKey={seat.avatarKey} size={22} />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-bold text-ink">
                    {seat.username}
                  </span>
                </div>

                <div className="mt-2 space-y-2">
                  {seat.hands.length === 0 ? (
                    <div className="flex gap-1">
                      <PlayingCard card={null} size="sm" />
                      <PlayingCard card={null} size="sm" />
                    </div>
                  ) : (
                    seat.hands.map((hand, handIndex) => (
                      <div
                        key={handIndex}
                        className={cn(
                          "rounded-lg p-1",
                          isActor && state.actor?.hand === handIndex && "bg-sea/10 ring-1 ring-sea/40",
                        )}
                      >
                        <div className="flex flex-wrap gap-1">
                          {hand.cards.map((card, cardIndex) => (
                            <PlayingCard
                              key={cardKey(cardIndex, card, `h${handIndex}-`)}
                              card={card}
                              size="sm"
                              dealt
                            />
                          ))}
                        </div>
                        <p className="mt-1 text-xs font-black text-ink">
                          {hand.total}
                          {seat.result ? (
                            <span className={OUTCOMES[seat.result.hands[handIndex]?.outcome]?.tone}>
                              {" "}
                              · {OUTCOMES[seat.result.hands[handIndex]?.outcome]?.label}
                            </span>
                          ) : hand.busted ? (
                            <span className="text-berry"> · Bust</span>
                          ) : hand.blackjack ? (
                            <span className="text-grass"> · Blackjack!</span>
                          ) : hand.doubled ? (
                            <span className="text-ink-faint"> · doubled</span>
                          ) : null}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                <div className="mt-1 min-h-9">
                  {seat.result ? (
                    <Chips
                      credits={seat.result.returned - seat.result.staked}
                      showSign
                      className={cn(
                        "text-sm",
                        seat.result.returned > seat.result.staked
                          ? "text-grass"
                          : seat.result.returned === seat.result.staked
                            ? "text-ink-soft"
                            : "text-berry",
                      )}
                    />
                  ) : seat.bet > 0 ? (
                    <ChipStack
                      credits={seat.hands.reduce((sum, hand) => sum + hand.bet, 0) || seat.bet}
                      size={16}
                    />
                  ) : null}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </div>

      <Panel className="space-y-3">
        {error ? (
          <p role="alert" className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
            {error}
          </p>
        ) : null}

        {state?.endsIn != null ? (
          <TimeBar
            seconds={secondsLeft}
            of={{ betting: 15, insurance: 10, playing: 20 }[state.phase] ?? 20}
          />
        ) : null}

        {!signedIn ? (
          <Link href="/register">
            <Button className="w-full py-3">Sign up to play</Button>
          </Link>
        ) : !mySeat ? (
          <p className="text-center text-sm text-ink-faint">
            {unlocked ? "Pick a seat to join the next round." : "You're watching."}
          </p>
        ) : state?.phase === "betting" && mySeat.bet > 0 ? (
          <p className="text-center text-sm font-bold text-ink">
            <Chips credits={mySeat.bet} /> down. Dealing in {Math.ceil(secondsLeft)}s, or as soon as
            everyone has bet.
          </p>
        ) : state?.phase === "betting" ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <StakeInput
              value={stakeText}
              onChange={setStakeText}
              balance={balance}
              min={state.minBet}
              max={state.maxBet}
            />
            <Button
              variant="bet"
              className="self-end px-8 py-3"
              disabled={stake < state.minBet || stake > state.maxBet || stake > balance}
              onClick={() => send({ t: "bj:bet", tableId, stake })}
            >
              Bet · {Math.ceil(secondsLeft)}s
            </Button>
          </div>
        ) : state?.phase === "insurance" && mySeat.bet > 0 && !mySeat.insuranceAnswered ? (
          <>
            <p className="text-center text-sm font-bold text-ink">
              The dealer shows an ace. Insurance costs half your bet and pays 2 to 1.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => send({ t: "bj:insurance", tableId, take: false })}>
                No thanks
              </Button>
              <Button
                variant="cash"
                disabled={balance < Math.floor(mySeat.bet / 2)}
                onClick={() => send({ t: "bj:insurance", tableId, take: true })}
              >
                Insure for {Math.floor(mySeat.bet / 2)}
              </Button>
            </div>
          </>
        ) : isMyTurn && myHand ? (
          <>
            <p className="text-sm font-black text-ink">Your turn · {Math.ceil(secondsLeft)}s</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Button variant="bet" onClick={() => send({ t: "bj:action", tableId, action: "hit" })}>
                Hit
              </Button>
              <Button onClick={() => send({ t: "bj:action", tableId, action: "stand" })}>Stand</Button>
              <Button
                variant="ghost"
                disabled={myHand.cards.length !== 2 || balance < myHand.bet}
                onClick={() => send({ t: "bj:action", tableId, action: "double" })}
              >
                Double
              </Button>
              <Button
                variant="ghost"
                disabled={
                  myHand.cards.length !== 2 ||
                  myHand.cards[0] % 13 !== myHand.cards[1] % 13 ||
                  mySeat.hands.length >= 4 ||
                  balance < myHand.bet
                }
                onClick={() => send({ t: "bj:action", tableId, action: "split" })}
              >
                Split
              </Button>
            </div>
          </>
        ) : (
          <p className="text-center text-sm text-ink-faint">
            {state?.phase === "settled"
              ? "The next round starts in a few seconds."
              : mySeat.bet === 0
                ? "You're in from the next round."
                : "Waiting for the table."}
          </p>
        )}
      </Panel>

      <TableChat room={`bj:${tableId}`} signedIn={signedIn} className="mt-4" />

      {state ? (
        <p className="mt-3 break-all text-center font-mono text-[10px] text-ink-faint">
          shoe seed hash: {state.shoe.serverSeedHash} · revealed when the shoe is retired
        </p>
      ) : null}
    </div>
  );
}
