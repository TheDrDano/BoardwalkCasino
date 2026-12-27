"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { useEffect, useState } from "react";

import { useChannel, useRealtime, useWaitingText, type Message } from "@/components/realtime-provider";
import { PokerFelt } from "@/components/live/poker-felt";
import { JoinNotice, TimeBar, useCountdown, useUnlocked } from "@/components/live/live-ui";
import { Fit, type Size } from "@/components/play/fit";
import { TableChat } from "@/components/live/table-chat";
import { Badge, Button, Chips, Panel } from "@/components/ui";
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

/** The table and the buttons below it. The chat may be further down. */
const SIZES: Size[] = [{ width: 1180, height: 830 }];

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
  leaving: boolean;
  canRaise: boolean;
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
  endsIn: number | null;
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
  const waiting = useWaitingText();

  const [tables, setTables] = useState<TableSummary[]>([]);
  const [tableId, setTableId] = useState<string | null>(null);
  const [state, setState] = useState<TableState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [raiseTo, setRaiseTo] = useState("");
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
    if (message.t === "holdem:state" && message.tableId === tableId) {
      setState(message as unknown as TableState);
    }
  });

  // Listened to everywhere, because opening a table can be refused before there is one.
  useChannel("lobby", (message: Message) => {
    if (message.t !== "error") return;
    setError(String(message.message));
    setTimeout(() => setError(null), 5_000);
  });

  useEffect(() => {
    if (status === "open") send({ t: "holdem:tables" });
  }, [status, send]);

  const mySeat = state?.seats.find((seat) => seat?.userId === me?.id) ?? null;
  const isMyTurn = Boolean(mySeat && state?.actor === mySeat.index);
  const toCall = state && mySeat ? Math.max(0, state.currentBet - mySeat.bet) : 0;

  const secondsLeft = useCountdown(state?.endsIn, state);
  const unlocked = useUnlocked("liveTables");

  const allInTo = mySeat ? mySeat.stack + mySeat.bet : 0;
  // With less than a full raise behind, the only raise left is all in.
  const minRaiseTo = state ? Math.min(state.currentBet + state.minRaise, allInTo) : 0;
  const canRaise = Boolean(state && mySeat?.canRaise && allInTo > state.currentBet);
  const target = Math.max(minRaiseTo, Math.min(allInTo, Math.floor(Number(raiseTo)) || 0));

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
    !mySeat?.allIn &&
    state?.phase !== "waiting" &&
    state?.phase !== "showdown" &&
    state?.phase !== "runout";

  useEffect(() => {
    if (!mySeat) setConfirmStand(false);
  }, [mySeat]);

  /* --------------------------------------------------------- table picker */

  if (!tableId) {
    return (
      <div className="mx-auto max-w-6xl px-3 py-6 sm:px-5">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
            <Icon name="arrowLeft" size={15} /> Lobby
          </Link>
          <Icon name="club" size={26} className="text-coral" />
          <h1 className="text-xl font-black text-ink">Texas Hold&apos;em</h1>
          <Badge tone="berry">Live</Badge>
        </div>

        <JoinNotice feature="liveTables" what="Poker" />

        <p className="mb-4 text-sm text-ink-soft">
          No-limit, against other players. The house takes a capped 3% of pots that see a flop, and
          nothing else.
        </p>

        {error ? (
          <p role="alert" className="mb-4 rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-sm font-bold text-berry">
            {error}
          </p>
        ) : null}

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
              <Button disabled={!signedIn || !unlocked} onClick={() => setCreating(true)}>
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
                  bigBlind: Number(form.bigBlind),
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
                    inputMode="numeric"
                    value={form.bigBlind}
                    onChange={(event) => setForm({ ...form, bigBlind: event.target.value })}
                    className="tnum w-full rounded-xl border-2 border-line bg-sand/60 px-3 py-2 font-bold outline-none focus:border-sea"
                  />
                  <span className="mt-1 block text-[11px] text-ink-faint">
                    {TABLE_LIMITS.minBlind} to {TABLE_LIMITS.maxBlind}. The small blind is half.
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
                  bigBlind: Number(form.bigBlind),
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
              {status === "open" ? "No tables running." : waiting}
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
    <Fit sizes={SIZES} max={1.6}>
    <div className="mx-auto w-full max-w-6xl px-3 py-4 sm:px-5">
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

      <JoinNotice feature="liveTables" what="Poker" />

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
          winners={
            new Set(
              state?.phase === "showdown" ? state.lastResult?.winners.map((winner) => winner.seat) : [],
            )
          }
          canSit={signedIn && unlocked && !mySeat}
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
            <div className="flex items-center gap-3">
              <p className="shrink-0 text-sm font-black text-ink">Your turn · {Math.ceil(secondsLeft)}s</p>
              <div className="flex-1">
                <TimeBar seconds={secondsLeft} of={20} />
              </div>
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
                disabled={!canRaise}
                onClick={() => send({ t: "holdem:action", tableId, action: "raise", to: target })}
              >
                {/* The total you'll have in, not the amount on top. */}
                {target === allInTo ? "All in" : state!.currentBet === 0 ? "Bet" : "Raise to"}{" "}
                <Chips credits={target} />
              </Button>
            </div>

            {canRaise ? (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="range"
                  aria-label="Raise to"
                  min={minRaiseTo}
                  max={allInTo}
                  value={target}
                  onChange={(event) => setRaiseTo(event.target.value)}
                  className="min-w-32 flex-1 accent-coral"
                />
                <input
                  inputMode="numeric"
                  aria-label="Raise to, in tokens"
                  value={raiseTo}
                  onChange={(event) => setRaiseTo(event.target.value.replace(/[^0-9]/g, ""))}
                  className="tnum w-24 rounded-lg border border-line bg-sand/70 px-3 py-2 text-sm font-bold outline-none focus:border-sea/60"
                />
                {[
                  { label: "Min", value: minRaiseTo },
                  { label: "½ pot", value: Math.floor((state!.pot + toCall) / 2) + state!.currentBet },
                  { label: "Pot", value: state!.pot + toCall + state!.currentBet },
                  { label: "All in", value: allInTo },
                ].map((shortcut) => (
                  <button
                    key={shortcut.label}
                    type="button"
                    onClick={() =>
                      setRaiseTo(String(Math.max(minRaiseTo, Math.min(allInTo, shortcut.value))))
                    }
                    className="rounded-lg border border-line bg-mist px-2.5 py-2 text-xs font-bold text-ink-soft hover:text-ink"
                  >
                    {shortcut.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-ink-faint">
            {state?.phase === "waiting"
              ? "Waiting for another player."
              : state?.phase === "showdown"
                ? "The next hand starts in a few seconds."
                : mySeat.leaving
                  ? "You're all in. You'll leave when this hand is over."
                  : mySeat.inHand && !mySeat.folded
                    ? `Waiting for ${state?.seats[state.actor ?? -1]?.username ?? "the table"}.`
                    : "You're in from the next hand."}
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
    </Fit>
  );
}
