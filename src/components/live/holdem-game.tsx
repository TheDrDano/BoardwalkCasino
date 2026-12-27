"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { useEffect, useMemo, useState } from "react";

import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import { PokerFelt } from "@/components/live/poker-felt";
import { TableChat } from "@/components/live/table-chat";
import { Avatar, Badge, Button, Chips, Panel, PlayingCard } from "@/components/ui";
import { CREDITS_PER_CHIP } from "@shared/chips.mjs";
import { TABLE_LIMITS, validateTable } from "@shared/poker.mjs";
import { cn } from "@/lib/utils";

/**
 * Texas Hold'em.
 *
 * ============================================================================
 * THIS COMPONENT ONLY EVER RECEIVES CARDS IT IS ALLOWED TO SEE.
 * ============================================================================
 *
 * The server builds a separate payload per recipient (`viewFor` in
 * realtime/holdem.mjs), so another player's `cards` field is null until a
 * showdown legitimately exposes it. There is no filtering to do here, and there
 * must not be: "the client hides the other hands" is not privacy, it is a
 * suggestion that anyone with a network tab can decline.
 */

type Seat = {
  index: number;
  userId: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  stack: number;
  bet: number;
  folded: boolean;
  allIn: boolean;
  sittingOut: boolean;
  lastAction: string | null;
  inHand: boolean;
  cardCount: number;
  cards: number[] | null;
  hand: string | null;
};

type TableState = {
  tableId: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
  phase: string;
  board: number[];
  button: number;
  currentBet: number;
  minRaise: number;
  actor: number | null;
  actionDeadline: number | null;
  pot: number;
  handNumber: number;
  serverSeedHash: string | null;
  lastResult: {
    winners: Array<{ seat: number; username: string; amount: number; hand: string | null }>;
    pot: number;
    rake: number;
    serverSeed: string | null;
  } | null;
  seats: Array<Seat | null>;
};

type TableSummary = {
  id: string;
  name: string;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
  maxSeats: number;
  seated: number;
  phase: string;
  /** Null for a house table. */
  createdBy: string | null;
  ephemeral: boolean;
};

export function HoldemGame({ signedIn }: { signedIn: boolean }) {
  const { send, me, status, balance } = useRealtime();

  const [tables, setTables] = useState<TableSummary[]>([]);
  const [tableId, setTableId] = useState<string | null>(null);
  const [state, setState] = useState<TableState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [raiseTo, setRaiseTo] = useState("");
  const [now, setNow] = useState(Date.now());

  // Which empty seat the buy-in step is open for, if any.
  const [sittingSeat, setSittingSeat] = useState<number | null>(null);
  const [buyIn, setBuyIn] = useState("");

  // The create-a-table form.
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", bigBlind: "2", maxSeats: 6, buyInBb: 100 });

  useChannel("lobby", (message: Message) => {
    if (message.t === "hello") {
      setTables(((message.tables as { holdem: TableSummary[] })?.holdem ?? []) as TableSummary[]);
    }
    if (message.t === "holdem:tables") setTables(message.tables as TableSummary[]);
    // Opening a table drops you straight into it — nobody creates a table in
    // order to then go and find it in a list.
    if (message.t === "holdem:created") {
      setCreating(false);
      setTableId(String(message.tableId));
    }
  });

  useChannel(tableId ? `holdem:${tableId}` : null, (message: Message) => {
    if (message.t === "holdem:state") setState(message as unknown as TableState);
    if (message.t === "error") {
      setError(String(message.message));
      setTimeout(() => setError(null), 3_000);
    }
  });

  useEffect(() => {
    if (status === "open") send({ t: "holdem:tables" });
  }, [status, send]);

  // Drives the action clock. One interval for the whole table rather than one
  // per seat.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);

  const mySeat = state?.seats.find((seat) => seat?.userId === me?.id) ?? null;
  const isMyTurn = Boolean(mySeat && state?.actor === mySeat.index);
  const toCall = state && mySeat ? Math.max(0, state.currentBet - mySeat.bet) : 0;

  const secondsLeft =
    state?.actionDeadline && state.actionDeadline > now
      ? (state.actionDeadline - now) / 1000
      : 0;

  const minRaiseTo = state ? state.currentBet + state.minRaise : 0;

  useEffect(() => {
    if (isMyTurn) setRaiseTo(String(minRaiseTo));
  }, [isMyTurn, minRaiseTo]);

  // Default to the biggest stack the player can actually afford, capped at the
  // table maximum — the common case is "bring what I can".
  useEffect(() => {
    if (sittingSeat === null || !state) return;
    setBuyIn(String(Math.min(state.maxBuyIn, balance)));
  }, [sittingSeat, state?.maxBuyIn, balance]);

  // Taking a seat closes the step, however it happened.
  useEffect(() => {
    if (mySeat) setSittingSeat(null);
  }, [mySeat]);

  /**
   * Standing up is a two-step press MID-HAND ONLY.
   *
   * Leaving with cards out forfeits the hand and the chips already committed to
   * the pot, which is the correct rule — otherwise standing up would be a free
   * escape from a losing hand — but it is not what a player expects a button
   * next to "Fold" to do. Between hands there is nothing to lose, so it stays a
   * single press.
   */
  const [confirmStand, setConfirmStand] = useState(false);
  const inHand =
    Boolean(mySeat?.inHand) &&
    !mySeat?.folded &&
    state?.phase !== "waiting" &&
    state?.phase !== "payout";

  useEffect(() => {
    if (!mySeat) setConfirmStand(false);
  }, [mySeat]);

  /* --------------------------------------------------------- table picker */

  if (!tableId) {
    return (
      <div className="mx-auto max-w-4xl px-3 py-6 sm:px-5">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
            <Icon name="arrowLeft" size={15} /> Lobby
          </Link>
          <Icon name="club" size={26} className="text-coral" />
          <h1 className="text-xl font-black text-ink">Texas Hold&apos;em</h1>
          <Badge tone="berry">Live</Badge>
        </div>

        <p className="mb-4 text-sm text-ink-soft">
          Six-max, no-limit. The house takes 3% rake, capped, and only on pots that see a flop —
          everything else is players against each other.
        </p>

        {/* --------------------------------------------------- open a table */}
        <Panel className="mb-4">
          {!creating ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-black text-ink">Open your own table</h2>
                <p className="text-xs text-ink-faint">
                  Pick the blinds and the seat count. Anyone can join it.
                </p>
              </div>
              <Button disabled={!signedIn} onClick={() => setCreating(true)}>
                New table
              </Button>
            </div>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                send({
                  t: "holdem:create",
                  name: form.name,
                  bigBlind: Math.round(Number(form.bigBlind) * CREDITS_PER_CHIP),
                  maxSeats: form.maxSeats,
                  buyInBb: form.buyInBb,
                });
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                    Table name
                  </span>
                  <input
                    value={form.name}
                    onChange={(event) => setForm({ ...form, name: event.target.value })}
                    maxLength={TABLE_LIMITS.nameMax}
                    placeholder="Friday night"
                    className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-bold outline-none focus:border-sea"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                    Big blind (tokens)
                  </span>
                  <input
                    inputMode="decimal"
                    value={form.bigBlind}
                    onChange={(event) => setForm({ ...form, bigBlind: event.target.value })}
                    className="tnum w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-bold outline-none focus:border-sea"
                  />
                  <span className="mt-1 block text-[11px] text-ink-faint">
                    {TABLE_LIMITS.minBlind / 100} to {TABLE_LIMITS.maxBlind / 100}. The small blind
                    is half.
                  </span>
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                    Seats
                  </span>
                  <select
                    value={form.maxSeats}
                    onChange={(event) => setForm({ ...form, maxSeats: Number(event.target.value) })}
                    className="w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-bold outline-none focus:border-sea"
                  >
                    {TABLE_LIMITS.seats.map((count: number) => (
                      <option key={count} value={count}>
                        {count} seats
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-ink-faint">
                    Max buy-in: {form.buyInBb} big blinds
                  </span>
                  <input
                    type="range"
                    min={TABLE_LIMITS.minBuyInBb}
                    max={TABLE_LIMITS.maxBuyInBb}
                    step={10}
                    value={form.buyInBb}
                    onChange={(event) => setForm({ ...form, buyInBb: Number(event.target.value) })}
                    className="w-full accent-coral"
                  />
                </label>
              </div>

              {/* The SAME validator the realtime service runs, so the button
                  never offers something the server is about to refuse. */}
              {(() => {
                const error = validateTable({
                  name: form.name,
                  bigBlind: Math.round(Number(form.bigBlind) * CREDITS_PER_CHIP),
                  maxSeats: form.maxSeats,
                  buyInBb: form.buyInBb,
                });

                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" disabled={Boolean(error)}>
                      Open table
                    </Button>
                    <Button type="button" variant="ghost" onClick={() => setCreating(false)}>
                      Cancel
                    </Button>
                    {error && form.name ? (
                      <span className="text-xs font-bold text-berry">{error}</span>
                    ) : null}
                  </div>
                );
              })()}
            </form>
          )}
        </Panel>

        <div className="grid gap-3 sm:grid-cols-2">
          {tables.length === 0 ? (
            <Panel className="sm:col-span-2 text-center text-sm text-ink-faint">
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
                <div className="flex items-start justify-between gap-2">
                  <h2 className="min-w-0 truncate text-base font-black text-ink">{table.name}</h2>
                  <span className="flex shrink-0 gap-1">
                    {table.createdBy === me?.id ? (
                      <Badge tone="coral">yours</Badge>
                    ) : table.ephemeral ? (
                      <Badge tone="neutral">player</Badge>
                    ) : (
                      <Badge tone="sunshine">house</Badge>
                    )}
                    <Badge tone={table.seated > 0 ? "grass" : "neutral"}>
                      {table.seated}/{table.maxSeats}
                    </Badge>
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-faint">
                  Blinds <Chips credits={table.smallBlind} /> / <Chips credits={table.bigBlind} />
                </p>
                <p className="text-xs text-ink-faint">
                  Buy-in <Chips credits={table.minBuyIn} /> to <Chips credits={table.maxBuyIn} />
                </p>
              </button>
            ))
          )}
        </div>

        <p className="mt-4 text-[11px] leading-relaxed text-ink-faint">
          Player tables close once they have sat empty for ten minutes, and anyone still seated gets
          their stack back. Blinds on them are capped below the house games on purpose: poker is the
          one place tokens move between players rather than against the house, and a private
          high-stakes table is the obvious tool for shifting a balance between two accounts.
        </p>
      </div>
    );
  }

  /* ----------------------------------------------------------------- table */

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-5">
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
          <Badge tone="neutral">
            <Chips credits={state.smallBlind} />/<Chips credits={state.bigBlind} />
          </Badge>
        ) : null}
        {state?.handNumber ? <Badge tone="sea">Hand #{state.handNumber}</Badge> : null}

        <div className="ml-auto flex items-center gap-2">
          {/* IN THE HEADER, NOT THE ACTION ROW. It used to live in the branch
              that renders while you are waiting on someone else, which meant it
              vanished the moment it was your turn — exactly when a player who
              wants out is most likely to look for it. */}
          {mySeat ? (
            <button
              type="button"
              onClick={() => {
                if (inHand && !confirmStand) {
                  setConfirmStand(true);
                  return;
                }
                send({ t: "holdem:stand", tableId });
                setConfirmStand(false);
              }}
              onBlur={() => setConfirmStand(false)}
              className={cn(
                "rounded-lg border-2 px-3 py-1.5 text-xs font-bold",
                confirmStand
                  ? "border-berry bg-berry-wash text-berry"
                  : "border-line text-ink-faint hover:border-coral/50 hover:text-coral",
              )}
            >
              {confirmStand ? "Forfeit hand and leave?" : "Stand up"}
            </button>
          ) : null}

          {/* Only the owner sees this, and only the server decides whether it
              is allowed — it refuses while anyone else is still seated. */}
          {tables.find((t) => t.id === tableId)?.createdBy === me?.id ? (
            <button
              type="button"
              onClick={() => send({ t: "holdem:close", tableId })}
              className="rounded-lg border-2 border-line px-3 py-1.5 text-xs font-bold text-ink-faint hover:border-berry/50 hover:text-berry"
            >
              Close table
            </button>
          ) : null}
        </div>
      </div>

      {/* ------------------------------------------------------------ felt */}
      <div className="mb-4">
        <PokerFelt
          seats={state?.seats ?? []}
          button={state?.button ?? 0}
          actor={state?.actor ?? null}
          phase={state?.phase ?? "waiting"}
          board={state?.board ?? []}
          pot={state?.pot ?? 0}
          meId={me?.id}
          canSit={signedIn && !mySeat}
          // Clicking a seat OPENS THE BUY-IN STEP rather than sitting straight
          // down. It used to send `maxBuyIn` every time, which had two failure
          // modes: anyone whose balance was below the table maximum simply
          // could not sit — they got "Not enough chips" with no hint that a
          // smaller stack was allowed — and if the table state had not arrived
          // yet it sent `undefined`, which the server rejected as "outside the
          // table range".
          //
          // How much to bring is also a real poker decision, not a detail to
          // decide on someone's behalf.
          onSit={(seatIndex) => setSittingSeat(seatIndex)}
        />

        {state?.lastResult?.winners.length ? (
          <div className="animate-pop mt-3 text-center">
            {state.lastResult.winners.map((winner, index) => (
              <p key={index} className="text-sm font-black text-grass">
                {winner.username} wins <Chips credits={winner.amount} />
                {winner.hand ? <span className="text-ink-soft"> · {winner.hand}</span> : null}
              </p>
            ))}
            {state.lastResult.rake > 0 ? (
              <p className="text-[10px] text-ink-faint">
                rake <Chips credits={state.lastResult.rake} />
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      {/* --------------------------------------------------------- buy-in */}
      {sittingSeat !== null && state ? (
        <Panel className="mb-4 space-y-3">
          {(() => {
            // The ceiling is whichever runs out first: the table's maximum or
            // what the player actually holds.
            const ceiling = Math.min(state.maxBuyIn, balance);
            const tooPoor = balance < state.minBuyIn;
            const amount = Number(buyIn) || 0;
            const valid = !tooPoor && amount >= state.minBuyIn && amount <= ceiling;

            if (tooPoor) {
              return (
                <>
                  <h2 className="text-sm font-black text-ink">Not enough to sit here</h2>
                  {/* Says what is needed and by how much, rather than the old
                      bare "Not enough chips" after the fact. */}
                  <p className="text-xs leading-relaxed text-ink-soft">
                    This table needs at least <Chips credits={state.minBuyIn} /> to take a seat.
                    You have <Chips credits={balance} /> — <Chips credits={state.minBuyIn - balance} />{" "}
                    short. Try a smaller table, or claim your Daily Cache.
                  </p>
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => setSittingSeat(null)}>
                      Close
                    </Button>
                    <Link href="/rewards">
                      <Button variant="cash">Daily Cache</Button>
                    </Link>
                  </div>
                </>
              );
            }

            return (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-black text-ink">
                    Buy in to seat {sittingSeat + 1}
                  </h2>
                  <span className="text-xs text-ink-faint">
                    <Chips credits={state.minBuyIn} /> to <Chips credits={ceiling} />
                    {ceiling < state.maxBuyIn ? " (your balance)" : null}
                  </span>
                </div>

                <input
                  type="range"
                  min={state.minBuyIn}
                  max={ceiling}
                  step={state.bigBlind}
                  value={Math.min(Math.max(amount, state.minBuyIn), ceiling)}
                  onChange={(event) => setBuyIn(event.target.value)}
                  className="w-full accent-coral"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    inputMode="numeric"
                    value={buyIn}
                    onChange={(event) => setBuyIn(event.target.value.replace(/[^0-9]/g, ""))}
                    className="tnum w-32 rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-bold outline-none focus:border-sea"
                  />

                  {/* Stack size in big blinds is how poker players actually
                      think about a buy-in. */}
                  <span className="text-xs font-bold text-ink-faint">
                    {state.bigBlind > 0 ? Math.floor(amount / state.bigBlind) : 0} big blinds
                  </span>

                  <div className="ml-auto flex gap-2">
                    <Button variant="ghost" onClick={() => setSittingSeat(null)}>
                      Cancel
                    </Button>
                    <Button
                      disabled={!valid}
                      onClick={() =>
                        send({ t: "holdem:sit", tableId, seat: sittingSeat, buyIn: amount })
                      }
                    >
                      Sit down
                    </Button>
                  </div>
                </div>
              </>
            );
          })()}
        </Panel>
      ) : null}

      {/* --------------------------------------------------------- actions */}
      <Panel>
        {error ? (
          <p role="alert" className="mb-3 rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
            {error}
          </p>
        ) : null}

        {!signedIn ? (
          <Link href="/register">
            <Button className="w-full py-3">Sign up to play</Button>
          </Link>
        ) : !mySeat ? (
          <p className="text-center text-sm text-ink-faint">Take a seat above to join the next hand.</p>
        ) : isMyTurn ? (
          <div className="space-y-3">
            <div className="h-1 overflow-hidden rounded-full bg-mist">
              <div
                className="h-full bg-sea transition-[width] duration-200 ease-linear"
                style={{ width: `${Math.min(100, (secondsLeft / 20) * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Button
                variant="danger"
                onClick={() => send({ t: "holdem:action", tableId, action: "fold" })}
              >
                Fold
              </Button>

              {toCall === 0 ? (
                <Button
                  variant="ghost"
                  onClick={() => send({ t: "holdem:action", tableId, action: "check" })}
                >
                  Check
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() => send({ t: "holdem:action", tableId, action: "call" })}
                >
                  Call <Chips credits={Math.min(toCall, mySeat.stack)} />
                </Button>
              )}

              <Button
                variant="bet"
                disabled={mySeat.stack + mySeat.bet <= state!.currentBet}
                onClick={() =>
                  send({ t: "holdem:action", tableId, action: "raise", to: Number(raiseTo) })
                }
              >
                {state!.currentBet === 0 ? "Bet" : "Raise"}
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <input
                inputMode="numeric"
                value={raiseTo}
                onChange={(event) => setRaiseTo(event.target.value)}
                className="tnum min-w-0 flex-1 rounded-lg border border-line bg-sand/70 px-3 py-2 text-sm font-bold outline-none focus:border-sea/60"
              />
              {/* Raise-TO, not raise-by. The protocol uses the total, and the
                  shortcuts compute it so the two can never disagree. */}
              {[
                { label: "min", value: minRaiseTo },
                { label: "½ pot", value: Math.floor(state!.pot / 2) + state!.currentBet },
                { label: "pot", value: state!.pot + state!.currentBet },
                { label: "all in", value: mySeat.stack + mySeat.bet },
              ].map((shortcut) => (
                <button
                  key={shortcut.label}
                  type="button"
                  onClick={() => setRaiseTo(String(shortcut.value))}
                  className="rounded-lg border border-line bg-mist px-2 py-2 text-[11px] font-bold text-ink-soft hover:text-ink"
                >
                  {shortcut.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-ink-faint">
            {state?.phase === "waiting"
              ? "Waiting for another player."
              : "Waiting for your turn."}
          </p>
        )}
      </Panel>

      <TableChat room={`holdem:${tableId}`} signedIn={signedIn} className="mt-4" />

      {state?.serverSeedHash ? (
        <p className="mt-3 break-all text-center font-mono text-[10px] text-ink-faint">
          hand seed hash: {state.serverSeedHash}
          {state.lastResult?.serverSeed ? (
            <>
              <br />
              revealed: {state.lastResult.serverSeed}
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
