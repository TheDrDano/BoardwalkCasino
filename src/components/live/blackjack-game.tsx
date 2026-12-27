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
  hands: Hand[];
  result: { returned: number; staked: number } | null;
};

type TableState = {
  tableId: string;
  name: string;
  minBet: number;
  maxBet: number;
  phase: string;
  deadline: number | null;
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
  const [now, setNow] = useState(Date.now());

  useChannel("lobby", (message: Message) => {
    if (message.t === "hello") {
      setTables(((message.tables as { blackjack: TableSummary[] })?.blackjack ?? []) as TableSummary[]);
    }
    if (message.t === "bj:tables") setTables(message.tables as TableSummary[]);
  });

  useChannel(tableId ? `bj:${tableId}` : null, (message: Message) => {
    if (message.t === "bj:state") setState(message as unknown as TableState);
    if (message.t === "error") {
      setError(String(message.message));
      setTimeout(() => setError(null), 3_000);
    }
  });

  useEffect(() => {
    if (status === "open") send({ t: "bj:tables" });
  }, [status, send]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);

  const mySeat = state?.seats.find((seat) => seat?.userId === me?.id) ?? null;
  const isMyTurn = Boolean(mySeat && state?.actor?.seat === mySeat.index);
  const myHand = isMyTurn && state?.actor ? mySeat?.hands[state.actor.hand] : null;

  const secondsLeft = state?.deadline && state.deadline > now ? (state.deadline - now) / 1000 : 0;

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

        <p className="mb-4 text-sm text-ink-soft">
          Six-deck shoe dealt down to the cut card, so counting genuinely works — and the running
          count is on screen for everybody, not just whoever is keeping it.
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
            <Badge tone="neutral">{state.phase}</Badge>
            <Badge tone={state.shoe.count > 0 ? "grass" : "neutral"}>
              count {state.shoe.count > 0 ? `+${state.shoe.count}` : state.shoe.count}
            </Badge>
            <span className="text-xs text-ink-faint">
              shoe {state.shoe.penetration}% dealt
            </span>
          </>
        ) : null}
      </div>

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
              <PlayingCard key={cardKey(state.dealer.length, null, "hole")} card={0} hidden dealt />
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
                  disabled={!signedIn || Boolean(mySeat)}
                  onClick={() => send({ t: "bj:sit", tableId, seat: index })}
                  className="rounded-xl border-2 border-dashed border-white/25 bg-black/10 py-8 text-xs font-bold text-white/65 backdrop-blur-[2px] transition-colors hover:border-sunshine/60 hover:text-sunshine disabled:opacity-40"
                >
                  Sit
                </button>
              );
            }

            return (
              <div
                key={index}
                className={cn(
                  "felt-piece rounded-xl border-2 p-2.5 backdrop-blur-[2px]",
                  isActor ? "border-sea bg-paper/95" : "border-line bg-paper/90",
                  isMe && "ring-1 ring-sunshine/40",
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
                        <p className="mt-1 text-[10px] font-black">
                          {hand.total}
                          {hand.busted ? <span className="text-berry"> bust</span> : null}
                          {hand.blackjack ? <span className="text-sunshine"> BJ</span> : null}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                {seat.bet > 0 ? (
                  <Chips credits={seat.bet} compact className="mt-1 text-[10px] text-sunshine" />
                ) : null}
                {seat.result ? (
                  <p
                    className={cn(
                      "mt-1 text-[10px] font-black",
                      seat.result.returned > seat.result.staked ? "text-grass" : "text-berry",
                    )}
                  >
                    {seat.result.returned > seat.result.staked ? "+" : ""}
                    {((seat.result.returned - seat.result.staked) / 100).toFixed(2)}
                  </p>
                ) : null}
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

        {state?.deadline ? (
          <div className="h-1 overflow-hidden rounded-full bg-mist">
            <div
              className="h-full bg-sea transition-[width] duration-200 ease-linear"
              style={{ width: `${Math.min(100, (secondsLeft / 20) * 100)}%` }}
            />
          </div>
        ) : null}

        {!signedIn ? (
          <Link href="/register">
            <Button className="w-full py-3">Sign up to play</Button>
          </Link>
        ) : !mySeat ? (
          <p className="text-center text-sm text-ink-faint">Take a seat to join the next round.</p>
        ) : state?.phase === "betting" ? (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <StakeInput
              value={stakeText}
              onChange={setStakeText}
              balance={balance}
              min={state.minBet}
              max={state.maxBet}
              disabled={mySeat.bet > 0}
            />
            <Button
              variant="bet"
              className="self-end px-6 py-3"
              disabled={mySeat.bet > 0}
              onClick={() => send({ t: "bj:bet", tableId, stake: parseChips(stakeText) ?? 0 })}
            >
              {mySeat.bet > 0 ? "Bet placed" : `Bet · ${secondsLeft.toFixed(0)}s`}
            </Button>
          </div>
        ) : state?.phase === "insurance" ? (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => send({ t: "bj:insurance", tableId, take: false })}>
              No insurance
            </Button>
            <Button variant="cash" onClick={() => send({ t: "bj:insurance", tableId, take: true })}>
              Insure (half bet, pays 2:1)
            </Button>
          </div>
        ) : isMyTurn && myHand ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Button variant="ghost" onClick={() => send({ t: "bj:action", tableId, action: "hit" })}>
              Hit
            </Button>
            <Button variant="ghost" onClick={() => send({ t: "bj:action", tableId, action: "stand" })}>
              Stand
            </Button>
            <Button
              variant="ghost"
              disabled={myHand.cards.length !== 2}
              onClick={() => send({ t: "bj:action", tableId, action: "double" })}
            >
              Double
            </Button>
            <Button
              variant="ghost"
              disabled={
                myHand.cards.length !== 2 || myHand.cards[0] % 13 !== myHand.cards[1] % 13
              }
              onClick={() => send({ t: "bj:action", tableId, action: "split" })}
            >
              Split
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-ink-faint">Waiting for the table.</p>
            <Button
              variant="ghost"
              className="text-xs"
              onClick={() => send({ t: "bj:stand", tableId })}
            >
              Leave seat
            </Button>
          </div>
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
