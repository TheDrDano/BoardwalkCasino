"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { useEffect, useState } from "react";

import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import { RouletteWheel } from "@/components/play/roulette-wheel";
import { Avatar, Badge, Button, Chips, Panel, StakeInput } from "@/components/ui";
import { TableChat } from "@/components/live/table-chat";
import { parseChips } from "@shared/chips.mjs";
import { cn } from "@/lib/utils";

/**
 * Live Roulette — one wheel, everyone's chips on the same felt.
 *
 * The wheel animation is driven by the server's `durationMs` and the pocket it
 * has ALREADY decided, sent when the spin starts. Every client therefore lands
 * on the same number at the same moment; a locally-timed spin would have people
 * seeing the result at visibly different times, which around a shared table
 * reads as the site lying to somebody.
 */

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

type Placed = { type: string; numbers: number[]; index?: number; amount: number };
type Player = {
  userId: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  total: number;
  betCount: number;
};

export function LiveRouletteGame({
  signedIn,
  minBet,
  maxBet,
}: {
  signedIn: boolean;
  minBet: number;
  maxBet: number;
}) {
  const { send, balance, me, status } = useRealtime();

  const [phase, setPhase] = useState<"betting" | "spinning" | "result">("betting");
  const [endsIn, setEndsIn] = useState(0);
  const [pocket, setPocket] = useState<number | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [history, setHistory] = useState<Array<{ roundId: string; pocket: number; color: string }>>([]);
  const [confirmed, setConfirmed] = useState<Placed[]>([]);
  const [pending, setPending] = useState<Placed[]>([]);
  const [stakeText, setStakeText] = useState("100");
  const [error, setError] = useState<string | null>(null);
  const [spinAngle, setSpinAngle] = useState(0);

  useChannel("roulette", (message: Message) => {
    switch (message.t) {
      case "roulette:state":
        setPhase(message.phase as typeof phase);
        setEndsIn((message.endsIn as number) ?? 0);
        setPlayers((message.players as Player[]) ?? []);
        setHistory((message.history as typeof history) ?? []);
        setConfirmed((message.myBets as Placed[]) ?? []);
        setPocket((message.pocket as number) ?? null);
        break;

      case "roulette:spin": {
        setPhase("spinning");
        const index = message.wheelIndex as number;
        // Several full turns plus the landing angle, so it reads as a spin
        // rather than a jump.
        setSpinAngle(360 * 6 + (index / WHEEL_ORDER.length) * 360);
        break;
      }

      case "roulette:result":
        setPhase("result");
        setPocket(message.pocket as number);
        setHistory((message.history as typeof history) ?? []);
        setPending([]);
        setConfirmed([]);
        break;

      case "roulette:accepted":
        setConfirmed((message.bets as Placed[]) ?? []);
        setPending([]);
        break;

      case "roulette:players":
        setPlayers((message.players as Player[]) ?? []);
        break;

      case "error":
        setError(String(message.message));
        setPending([]);
        setTimeout(() => setError(null), 3_000);
        break;
    }
  });

  useEffect(() => {
    if (phase !== "betting" || endsIn <= 0) return;
    const timer = setInterval(() => setEndsIn((current) => Math.max(0, current - 100)), 100);
    return () => clearInterval(timer);
  }, [phase, endsIn > 0]);

  const unit = parseChips(stakeText) ?? 100;

  const keyOf = (bet: { type: string; numbers: number[]; index?: number }) =>
    `${bet.type}:${bet.numbers.join(",")}:${bet.index ?? ""}`;

  const add = (bet: Omit<Placed, "amount">) => {
    if (phase !== "betting") return;
    const next = [...pending];
    const at = next.findIndex((b) => keyOf(b) === keyOf(bet));
    if (at >= 0) next[at] = { ...next[at], amount: next[at].amount + unit };
    else next.push({ ...bet, amount: unit });
    setPending(next);
  };

  /**
   * Lifts a pending chip.
   *
   * ONLY PENDING CHIPS CAN BE LIFTED. Confirmed ones have already been
   * debited and are on the felt exactly as they would be at a real table —
   * taking a bet back after it is down is not a thing, and letting the client
   * ask for it would be a refund endpoint.
   */
  const remove = (bet: Omit<Placed, "amount">) => {
    if (phase !== "betting") return;
    const next = [...pending];
    const at = next.findIndex((b) => keyOf(b) === keyOf(bet));
    if (at < 0) return;
    if (next[at].amount <= unit) next.splice(at, 1);
    else next[at] = { ...next[at], amount: next[at].amount - unit };
    setPending(next);
  };

  const undo = () => {
    if (pending.length === 0) return;
    const next = [...pending];
    const last = next[next.length - 1];
    if (last.amount <= unit) next.pop();
    else next[next.length - 1] = { ...last, amount: last.amount - unit };
    setPending(next);
  };
  const pendingTotal = pending.reduce((sum, bet) => sum + bet.amount, 0);
  const confirmedTotal = confirmed.reduce((sum, bet) => sum + bet.amount, 0);

  const stakedOn = (type: string, numbers: number[] = [], index?: number) => {
    const key = keyOf({ type, numbers, index });
    return (
      (pending.find((b) => keyOf(b) === key)?.amount ?? 0) +
      (confirmed.find((b) => keyOf(b) === key)?.amount ?? 0)
    );
  };

  return (
    <div className="mx-auto max-w-[1400px] px-3 py-5 sm:px-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
          <Icon name="arrowLeft" size={15} /> Lobby
        </Link>
        <Icon name="wheel" size={26} className="text-coral" />
        <h1 className="text-xl font-black text-ink">Live Roulette</h1>
        <Badge tone="berry">Live</Badge>
        <Badge tone="sea">2.7% edge</Badge>
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Panel className="h-fit space-y-4 lg:sticky lg:top-[4.5rem]">
          <StakeInput
            value={stakeText}
            onChange={setStakeText}
            balance={balance}
            min={minBet}
            max={maxBet}
            disabled={phase !== "betting"}
          />

          <div className="rounded-xl border border-line bg-sand/40 p-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">
              {phase === "betting" ? "Betting closes in" : phase === "spinning" ? "Spinning" : "Result"}
            </p>
            <p className="tnum text-3xl font-black text-ink">
              {phase === "betting"
                ? `${(endsIn / 1000).toFixed(1)}s`
                : phase === "result" && pocket !== null
                  ? pocket
                  : "—"}
            </p>
          </div>

          {!signedIn ? (
            <Link href="/register" className="block">
              <Button className="w-full py-3.5">Sign up to play</Button>
            </Link>
          ) : (
            <>
              <Button
                variant="bet"
                className="w-full py-3.5"
                disabled={phase !== "betting" || pending.length === 0 || pendingTotal > balance}
                onClick={() => send({ t: "roulette:bet", bets: pending })}
              >
                Confirm <Chips credits={pendingTotal} className="ml-1" />
              </Button>

              {pending.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="ghost" onClick={undo}>
                    Undo chip
                  </Button>
                  <Button variant="ghost" onClick={() => setPending([])}>
                    Clear
                  </Button>
                </div>
              ) : null}

              {confirmedTotal > 0 ? (
                <p className="text-center text-xs font-bold text-grass">
                  <Chips credits={confirmedTotal} /> on the felt
                </p>
              ) : null}

              {/* Chips leave the balance when the bet is CONFIRMED, not when it
                  is settled — the same as a real table, and what stops a player
                  betting money they have already spent elsewhere. */}
              <p className="text-center text-[10px] leading-relaxed text-ink-faint">
                Confirmed chips leave your balance immediately and cannot be taken back off the
                felt.
              </p>
            </>
          )}

          {error ? (
            <p role="alert" className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
              {error}
            </p>
          ) : null}
        </Panel>

        <div className="space-y-4">
          <Panel className="flex flex-col items-center gap-4 py-6">
            <RouletteWheel
              pocket={phase === "result" || phase === "spinning" ? pocket : null}
              spinning={phase === "spinning" || phase === "result"}
              durationMs={8_000}
              size={280}
            />

            {history.length > 0 ? (
              <div className="flex flex-wrap justify-center gap-1">
                {history.slice(0, 18).map((round) => (
                  <span
                    key={round.roundId}
                    className={cn(
                      "tnum rounded-md px-1.5 py-0.5 text-[10px] font-black",
                      round.color === "green"
                        ? "bg-table-green text-white"
                        : round.color === "red"
                          ? "bg-table-red text-white"
                          : "bg-table-black text-white ring-1 ring-line",
                    )}
                  >
                    {round.pocket}
                  </span>
                ))}
              </div>
            ) : null}
          </Panel>

          {/* The felt. Same layout as the solo game. */}
          <Panel className="overflow-x-auto">
            <div className="flex min-w-[520px] gap-1">
              <button
                type="button"
                disabled={phase !== "betting"}
                onClick={() => add({ type: "straight", numbers: [0] })}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            remove({ type: "straight", numbers: [0] });
                          }}
                className={cn(
                  "flex w-10 items-center justify-center rounded-lg bg-table-green text-sm font-black text-white",
                  stakedOn("straight", [0]) > 0 && "ring-2 ring-sunshine",
                )}
              >
                0
              </button>

              <div className="grid flex-1 grid-rows-3 gap-1">
                {[2, 1, 0].map((row) => (
                  <div key={row} className="grid grid-cols-12 gap-1">
                    {Array.from({ length: 12 }).map((_, column) => {
                      const number = column * 3 + row + 1;
                      return (
                        <button
                          key={number}
                          type="button"
                          disabled={phase !== "betting"}
                          onClick={() => add({ type: "straight", numbers: [number] })}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            remove({ type: "straight", numbers: [number] });
                          }}
                          className={cn(
                            "tnum aspect-square rounded text-xs font-black text-white transition-transform hover:scale-110",
                            RED.has(number) ? "bg-table-red" : "bg-table-black text-white ring-1 ring-line",
                            stakedOn("straight", [number]) > 0 && "ring-2 ring-sunshine",
                            pocket === number && phase === "result" && "ring-4 ring-ink",
                          )}
                        >
                          {number}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              <div className="grid grid-rows-3 gap-1">
                {[0, 1, 2].map((column) => (
                  <button
                    key={column}
                    type="button"
                    disabled={phase !== "betting"}
                    onClick={() => add({ type: "column", numbers: [], index: 2 - column })}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            remove({ type: "column", numbers: [], index: 2 - column });
                          }}
                    className={cn(
                      "w-10 rounded-lg border border-line bg-mist text-[10px] font-black text-ink-soft",
                      stakedOn("column", [], 2 - column) > 0 && "ring-2 ring-sunshine",
                    )}
                  >
                    2:1
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-1 grid min-w-[520px] grid-cols-3 gap-1">
              {["1st 12", "2nd 12", "3rd 12"].map((label, index) => (
                <button
                  key={label}
                  type="button"
                  disabled={phase !== "betting"}
                  onClick={() => add({ type: "dozen", numbers: [], index })}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            remove({ type: "dozen", numbers: [], index });
                          }}
                  className={cn(
                    "rounded-lg border border-line bg-mist py-2 text-xs font-black text-ink-soft",
                    stakedOn("dozen", [], index) > 0 && "ring-2 ring-sunshine",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-1 grid min-w-[520px] grid-cols-6 gap-1">
              {[
                { type: "low", label: "1-18" },
                { type: "even", label: "Even" },
                { type: "red", label: "Red" },
                { type: "black", label: "Black" },
                { type: "odd", label: "Odd" },
                { type: "high", label: "19-36" },
              ].map((bet) => (
                <button
                  key={bet.type}
                  type="button"
                  disabled={phase !== "betting"}
                  onClick={() => add({ type: bet.type, numbers: [] })}
                          onContextMenu={(event) => {
                            event.preventDefault();
                            remove({ type: bet.type, numbers: [] });
                          }}
                  className={cn(
                    "rounded-lg py-2 text-xs font-black",
                    bet.type === "red"
                      ? "bg-table-red text-white"
                      : bet.type === "black"
                        ? "bg-table-black text-white ring-1 ring-line"
                        : "border border-line bg-mist text-ink-soft",
                    stakedOn(bet.type) > 0 && "ring-2 ring-sunshine",
                  )}
                >
                  {bet.label}
                </button>
              ))}
            </div>
          </Panel>

          <Panel className="p-0">
            <h2 className="border-b border-line/60 px-4 py-2.5 text-xs font-black uppercase tracking-wider text-ink-faint">
              At the table · {players.length}
            </h2>
            <div className="max-h-52 overflow-y-auto">
              {players.length === 0 ? (
                <p className="py-6 text-center text-xs text-ink-faint">Nobody has bet yet.</p>
              ) : (
                players.map((player) => (
                  <div
                    key={player.userId}
                    className={cn(
                      "flex items-center gap-2.5 border-b border-line/30 px-4 py-2 last:border-0",
                      player.userId === me?.id && "bg-sea/5",
                    )}
                  >
                    <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={24} />
                    <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink-soft">
                      {player.username}
                    </span>
                    <span className="text-[10px] text-ink-faint">{player.betCount} bets</span>
                    <Chips credits={player.total} compact className="text-xs text-sunshine" />
                  </div>
                ))
              )}
            </div>
          </Panel>

          <TableChat room={"roulette"} signedIn={signedIn} label="Table chat" />
        </div>
      </div>
    </div>
  );
}
