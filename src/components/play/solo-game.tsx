"use client";

import Link from "next/link";
import { Icon } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";

import { BOARDS } from "@/components/play/boards";
import { Celebrate } from "@/components/play/celebrate";
import { Fit, type Size } from "@/components/play/fit";
import { Lever } from "@/components/play/lever";
import { PhoneBar } from "@/components/play/phone-bar";
import { useRealtime } from "@/components/realtime-provider";
import { Badge, Button, Chips, Multiplier, Panel, StakeInput, Stat } from "@/components/ui";
import { api, ApiFailure, messageOf } from "@/lib/api";
import type { GameMeta } from "@/lib/games";
import { motion } from "@/lib/motion";
import { parseChips } from "@shared/chips.mjs";
import { totalStaked, type RouletteBet } from "@shared/roulette.mjs";
import { cn } from "@/lib/utils";

/**
 * The shell every solo game sits in: stake box, bet button, result banner,
 * history strip and the fairness readout.
 *
 * ============================================================================
 * THE SHELL OWNS ALL SERVER TALK. BOARDS ARE PRESENTATION.
 * ============================================================================
 *
 * A board receives state and callbacks and renders; it never fetches. Sixteen
 * boards each with their own fetch logic would be sixteen places to get the
 * error handling, the busy state and the balance update subtly different — and
 * the one that forgets to disable its button during a request is the one that
 * lets a double-click place two bets.
 */

export const ROULETTE_SPIN_MS = 6_500;
/** From the throw until the last die lies still. */
export const DICE_MS = 2_700;
/** From letting go of the ball until it's in a slot. */
/** From lighting the fuse until the bang. */
export const LIMBO_MS = 1_500;
/** From the toss until the coin lies still. */
export const COIN_MS = 1_500;
/** One pull of the lever, and the pause before any free spins. */
export const SLOTS_SPIN_MS = 2_050;
export const SLOTS_BONUS_MS = 1_100;
/** A long bonus goes faster, so it never takes much more than fifteen seconds. */
export const slotsFreeSpinMs = (count: number) => Math.max(900, Math.min(1_900, 15_000 / Math.max(1, count)));
export const plinkoMs = (rows: number) => 900 + rows * 210;
/** Time between cards when a hand is dealt or the dealer plays out. */
export const CARD_MS = 420;

/**
 * How long the board needs to show a result, in milliseconds.
 *
 * Until then the balance, the banner and the winning number stay hidden, so the page never
 * gives away what the ball or the next card is about to show.
 *
 * This is for feel only. The token bucket in src/server/play.ts is the real rate limit.
 */
function revealMs(game: string, detail: Record<string, unknown>): number {
  const cards = (key: string) => (detail[key] as number[] | undefined)?.length ?? 0;
  switch (game) {
    case "roulette":
      return ROULETTE_SPIN_MS + 150;
    // The hole card turns over, then any cards the dealer draws.
    case "blackjack":
      return CARD_MS * cards("dealer");
    case "baccarat":
      return CARD_MS * (cards("player") + cards("banker") + 1);
    case "slots": {
      const free = (detail.freeSpins as unknown[]).length;
      return SLOTS_SPIN_MS + (free > 0 ? SLOTS_BONUS_MS + free * slotsFreeSpinMs(free) : 0);
    }
    case "limbo":
      return LIMBO_MS;
    // Cashing out needs no toss.
    case "coinflip":
      return detail.busted ? COIN_MS + 150 : 0;
    case "plinko":
      return plinkoMs(detail.rows as number);
    case "dice":
      return DICE_MS + 150;
    case "video-poker":
    case "hilo":
    case "ride-the-bus":
      return 450;
    default:
      return 0;
  }
}

/** Here you can bet again while the last ball is still falling, as often as you like. */
const KEEPS_GOING = new Set(["plinko"]);
/** Someone who clicks faster than the server takes bets has to wait this long in between. */
const RETRY_MS = 260;
const RETRIES = 20;
/** A small win leaves the sign of a bigger one up for this long. */
const CHEER_MS = 2_600;

/** Games played by putting chips on a layout: the bet is what's on it, not the stake box. */
const LAYOUT_TOTAL: Partial<Record<string, (input: Record<string, unknown>) => number>> = {
  roulette: (input) => totalStaked((input.bets as RouletteBet[]) ?? []),
  baccarat: (input) =>
    Object.values((input.bets as Record<string, number>) ?? {}).reduce((sum, n) => sum + n, 0),
};

/**
 * The size of each board, for making it larger. Dice, Plinko and Limbo aren't here: they draw
 * themselves to whatever size they get.
 */
const SIZES: Partial<Record<string, Size[]>> = {
  roulette: [
    { width: 760, height: 640, wide: true },
  ],
  blackjack: [{ width: 640, height: 450 }],
  baccarat: [{ width: 600, height: 480 }],
  "video-poker": [{ width: 520, height: 490 }],
  hilo: [{ width: 520, height: 440 }],
  "ride-the-bus": [{ width: 520, height: 430 }],
  mines: [
    { width: 420, height: 540 },
    { width: 730, height: 400, wide: true },
  ],
  slots: [
    { width: 600, height: 560 },
    { width: 990, height: 545, wide: true },
  ],
  coinflip: [{ width: 520, height: 500 }],
};

export type Fairness = { serverSeedHash: string; clientSeed: string; nonce: number };

export type Settled = {
  betId: string;
  stake: number;
  multiplier: number;
  payout: number;
  profit: number;
  balance: number;
  totalWagered: number;
  detail: Record<string, unknown>;
  fairness: Fairness;
};

export type RoundView = {
  state: Record<string, unknown>;
  cashout?: number;
  done: boolean;
};

export type BoardProps = {
  /** The last settled result, or null before the first bet. */
  result: Settled | null;
  /** True while the board is still showing `result`. Don't give the outcome away yet. */
  revealing: boolean;
  /** The in-progress round, for stateful games. */
  round: RoundView | null;
  /** Game-specific bet options, owned by the board. */
  input: Record<string, unknown>;
  setInput: (next: Record<string, unknown>) => void;
  busy: boolean;
  /** Sends an action to an open round (stateful games only). */
  act: (action: Record<string, unknown>) => void;
  /** What's in the stake box. For roulette and baccarat that's the size of one chip. */
  stake: number;
  balance: number;
};

type Config = { minBet: number; maxBet: number; houseEdgeBp: number; enabled: boolean };

export function SoloGame({
  game,
  config,
  signedIn,
  initialRound,
  initialFairness,
}: {
  game: GameMeta;
  config: Config;
  signedIn: boolean;
  initialRound: RoundView | null;
  initialFairness: Fairness | null;
}) {
  const { balance, setBalance, setWagered } = useRealtime();

  const [stakeText, setStakeText] = useState("100");
  const [input, setInput] = useState<Record<string, unknown>>({});
  const [result, setResult] = useState<Settled | null>(null);
  const [round, setRound] = useState<RoundView | null>(initialRound);
  const [fairness, setFairness] = useState<Fairness | null>(initialFairness);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  /** Since you opened this page. */
  const [session, setSession] = useState({ bets: 0, wagered: 0, profit: 0, best: 0 });
  /** How many results the board is still showing. */
  const [showing, setShowing] = useState(0);
  const revealing = showing > 0;
  /** Finishes those reveals early. */
  const reveals = useRef(new Set<() => void>());
  /** Already paid out by the server, but not on screen yet. */
  const held = useRef(0);

  const keepsGoing = KEEPS_GOING.has(game.key);
  /** Only when it keeps going: the last result that was fully shown, and the win to celebrate. */
  const [landed, setLanded] = useState<Settled | null>(null);
  const [cheer, setCheer] = useState<Settled | null>(null);
  const cheered = useRef({ at: 0, multiplier: 0 });
  /** Clicks the server hasn't answered yet. The first one is on its way. */
  const queue = useRef<Array<{ stake: number; input: Record<string, unknown> }>>([]);
  const [queued, setQueued] = useState({ count: 0, stake: 0 });

  const Board = BOARDS[game.key];

  // Guards a double-click while the request is in flight. `busy` state alone is
  // not enough: React batches, and two clicks in the same tick both see the old
  // value.
  const inFlight = useRef(false);
  const table = useRef<HTMLDivElement>(null);

  const layoutTotal = LAYOUT_TOTAL[game.key];
  /** What's in the box. */
  const unit = parseChips(stakeText) ?? 0;
  /** What the next bet costs. */
  const stake = layoutTotal ? layoutTotal(input) : unit;
  const canAfford = stake > 0 && stake <= balance - queued.stake;
  const withinLimits = stake >= config.minBet && stake <= config.maxBet;

  const call = useCallback(
    async (url: string, method: string, body?: unknown) => {
      if (inFlight.current) return null;
      inFlight.current = true;
      setBusy(true);
      setError(null);

      try {
        return await api<any>(url, { method, body });
      } catch (problem) {
        setError(messageOf(problem));
        return null;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [],
  );

  const applySettled = useCallback(
    (data: Settled) => {
      setResult(data);
      setRound(null);
      setFairness(data.fairness);

      const wait = revealMs(game.key, data.detail);
      const finish = () => {
        clearTimeout(timer);
        reveals.current.delete(finish);
        held.current -= data.payout;
        setShowing((current) => current - 1);
        setBalance((current) => current + data.payout);
        setLanded(data);
        const now = Date.now();
        if (data.profit > 0 && (now - cheered.current.at > CHEER_MS || data.multiplier >= cheered.current.multiplier)) {
          cheered.current = { at: now, multiplier: data.multiplier };
          setCheer(data);
        }
        // Keeps the header's level bar moving as you play, without a reload.
        if (typeof data.totalWagered === "number") setWagered(data.totalWagered);
        setHistory((current) => [data.multiplier, ...current].slice(0, 40));
        setSession((current) => ({
          bets: current.bets + 1,
          wagered: current.wagered + data.stake,
          profit: current.profit + data.profit,
          best: Math.max(current.best, data.multiplier),
        }));
      };

      // The bet has been paid, but the winnings only show up with the result.
      held.current += data.payout;
      setBalance(data.balance - held.current);
      setShowing((current) => current + 1);
      reveals.current.add(finish);
      const timer = wait > 0 ? setTimeout(finish, wait) : undefined;
      if (wait === 0) finish();
    },
    [setBalance, setWagered, game.key],
  );

  // Leaving in the middle of a spin still has to update the balance in the header.
  // Clicks that were still waiting aren't bets yet, so those are dropped.
  useEffect(() => {
    const running = reveals.current;
    return () => {
      queue.current = [];
      running.forEach((finish) => finish());
    };
  }, []);

  /** One bet for every click, in order, and as fast as the server takes them. */
  const addBet = useCallback(async () => {
    const line = queue.current;
    const count = () =>
      setQueued({ count: line.length, stake: line.reduce((sum, bet) => sum + bet.stake, 0) });
    line.push({ stake, input });
    count();
    setError(null);
    if (line.length > 1) return;

    // A new line means the page was left, or that a bet failed.
    let tries = 0;
    while (line.length > 0 && queue.current === line) {
      try {
        const data = await api<Settled>(`/api/play/${game.key}`, { method: "POST", body: line[0] });
        line.shift();
        tries = 0;
        applySettled(data);
      } catch (problem) {
        // Too fast. Nothing was bet, so the same one can go again.
        if (problem instanceof ApiFailure && problem.status === 429 && tries < RETRIES) {
          tries += 1;
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
          continue;
        }
        line.length = 0;
        setError(messageOf(problem));
      }
      count();
    }
  }, [stake, input, game.key, applySettled]);

  const placeBet = useCallback(async () => {
    if (!signedIn || !canAfford || !withinLimits) return;
    if (keepsGoing) return addBet();

    if (game.stateful) {
      const data = await call(`/api/round/${game.key}`, "POST", { stake, input });
      if (!data) return;

      if (data.open) {
        setRound(data.view);
        setFairness(data.fairness);
        setBalance(data.balance);
        setResult(null);
      } else {
        applySettled(data);
      }
      return;
    }

    const data = await call(`/api/play/${game.key}`, "POST", { stake, input });
    if (data) applySettled(data);
  }, [signedIn, canAfford, withinLimits, keepsGoing, addBet, game, stake, input, call, applySettled, setBalance]);

  const act = useCallback(
    async (action: Record<string, unknown>) => {
      const data = await call(`/api/round/${game.key}`, "PATCH", action);
      if (!data) return;

      if (data.open) {
        setRound(data.view);
        setBalance(data.balance);
      } else {
        applySettled(data);
      }
    },
    [call, game.key, applySettled, setBalance],
  );

  // Space bar re-bets. Every casino UI has this and its absence is felt
  // immediately on a game like dice, where the loop is bet-look-bet.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) {
        return;
      }
      event.preventDefault();
      // Holding it down would empty your balance when nothing makes it wait.
      if (keepsGoing ? !event.repeat : !busy && !revealing && !round) void placeBet();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, revealing, round, keepsGoing, placeBet]);

  const betLabel = round
    ? "Round in progress"
    : layoutTotal && stake === 0
      ? "Place a chip first"
      : game.key === "roulette"
        ? "Spin"
        : game.key === "mines" || game.key === "coinflip"
          ? "Start"
          : keepsGoing
            ? "Drop a ball"
          : game.stateful || game.key === "baccarat"
            ? "Deal"
            : "Bet";

  const locked = !keepsGoing && (busy || revealing);
  const shown = keepsGoing ? landed : revealing ? null : result;
  const win = keepsGoing ? cheer : shown;
  const cantBet = locked || Boolean(round) || !canAfford || !withinLimits || !config.enabled;

  const sizes = SIZES[game.key];
  const board = Board ? (
    <Board
      result={result}
      revealing={revealing}
      round={round}
      input={input}
      setInput={setInput}
      busy={busy || revealing || queued.count > 0}
      act={act}
      stake={unit}
      balance={balance}
    />
  ) : (
    <p className="text-sm text-ink-faint">This game has no board yet.</p>
  );

  return (
    <div className="mx-auto max-w-[1800px] px-3 py-4 sm:px-5">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Link href="/games" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
          <Icon name="arrowLeft" size={15} /> Games
        </Link>
        <Icon name={game.icon} size={26} className="text-coral" />
        <h1 className="text-xl font-black text-ink">{game.name}</h1>
        <Badge tone="sea">{game.edgeLabel}</Badge>
        {!config.enabled ? <Badge tone="berry">Closed</Badge> : null}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* ------------------------------------------------------ bet panel */}
        <Panel className="flex flex-col gap-4">
          <StakeInput
            value={stakeText}
            onChange={setStakeText}
            balance={balance}
            min={config.minBet}
            max={config.maxBet}
            disabled={locked || Boolean(round)}
            label={layoutTotal ? "Chip size" : undefined}
          />

          {signedIn && game.key === "slots" ? (
            <div className="flex justify-center py-1">
              <Lever
                label="Pull to spin"
                onPull={placeBet}
                disabled={
                  busy || revealing || !canAfford || !withinLimits || !config.enabled
                }
              />
            </div>
          ) : signedIn ? (
            <Button
              variant="bet"
              className="w-full py-3.5 text-base"
              onClick={placeBet}
              disabled={cantBet}
            >
              {betLabel}
              {layoutTotal && stake > 0 ? <Chips credits={stake} /> : null}
              {queued.count > 1 ? <span className="tnum opacity-80">+{queued.count - 1}</span> : null}
            </Button>
          ) : (
            <Link href="/register" className="block">
              <Button className="w-full py-3.5">Sign up to play</Button>
            </Link>
          )}

          {signedIn && stake > balance ? (
            <p className="text-xs font-bold text-berry">That&apos;s more than your balance.</p>
          ) : stake > 0 && !withinLimits ? (
            <p className="text-xs font-bold text-berry">
              {layoutTotal ? "Table limits" : "Limits"}: <Chips credits={config.minBet} /> –{" "}
              <Chips credits={config.maxBet} />
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
              {error}
            </p>
          ) : null}

          {/* One line that is always there: on a phone the board is below this, and it would
              jump with every result. */}
          {signedIn ? (
            <div className="flex h-7 items-center gap-1.5 overflow-hidden lg:hidden">
              {shown ? (
                <Chips
                  credits={shown.profit}
                  showSign
                  className={cn("mr-1 shrink-0 font-black", shown.profit > 0 ? "text-grass" : "text-ink-faint")}
                />
              ) : null}
              {history.length > 0 ? (
                history.map((multiplier, index) => <PastResult key={index} multiplier={multiplier} />)
              ) : (
                <span className="text-xs text-ink-faint">Your results show here.</span>
              )}
            </div>
          ) : null}

          {shown ? (
            <div
              // Popping up again for every ball would make it flicker.
              key={keepsGoing ? game.key : shown.betId}
              className={cn(
                "animate-pop rounded-xl border p-3 text-center max-lg:hidden",
                shown.profit > 0
                  ? "border-grass/40 bg-grass/10"
                  : shown.profit === 0
                    ? "border-line bg-mist"
                    : "border-berry/30 bg-berry/8",
              )}
            >
              <Multiplier value={shown.multiplier} className="text-2xl" />
              <p className="mt-0.5">
                <Chips
                  credits={shown.profit}
                  showSign
                  className={shown.profit > 0 ? "text-grass" : "text-ink-faint"}
                />
              </p>
            </div>
          ) : null}

          {history.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 max-lg:hidden">
              {history.map((multiplier, index) => (
                <PastResult key={index} multiplier={multiplier} />
              ))}
            </div>
          ) : null}

          {signedIn ? (
            <div className="mt-auto space-y-2 max-lg:hidden">
              <p className="text-xs font-bold text-ink-soft">This session</p>
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Bets" value={session.bets} />
                <Stat label="Best" value={`${session.best.toFixed(2)}×`} />
                <Stat label="Wagered" value={<Chips credits={session.wagered} />} />
                <Stat label="Result" value={<Chips credits={session.profit} showSign />} />
              </div>
            </div>
          ) : null}
        </Panel>

        {/* ---------------------------------------------------------- board */}
        <Panel
          ref={table}
          className="relative flex min-h-[420px] scroll-mt-16 flex-col p-4 sm:p-5 lg:min-h-[max(520px,calc(100dvh-8.5rem))]"
        >
          {sizes ? <Fit sizes={sizes}>{board}</Fit> : board}
          <Celebrate
            win={
              win && win.profit > 0
                ? { id: win.betId, multiplier: win.multiplier, profit: win.profit }
                : null
            }
          />
        </Panel>
      </div>

      {signedIn && layoutTotal && stake > 0 && !cantBet ? (
        <PhoneBar>
          <Button
            variant="bet"
            className="w-full py-3 text-base"
            onClick={() => {
              void placeBet();
              table.current?.scrollIntoView({ behavior: motion() === "full" ? "smooth" : "auto" });
            }}
          >
            {betLabel} <Chips credits={stake} />
          </Button>
        </PhoneBar>
      ) : null}
    </div>
  );
}

function PastResult({ multiplier }: { multiplier: number }) {
  return (
    <span
      className={cn(
        "tnum rounded-md px-2 py-1 text-xs font-bold",
        multiplier >= 2
          ? "bg-grass/15 text-grass"
          : multiplier > 0
            ? "bg-mist text-ink-soft"
            : "bg-berry/12 text-berry/80",
      )}
    >
      {multiplier.toFixed(2)}×
    </span>
  );
}
