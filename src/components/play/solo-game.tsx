"use client";

import Link from "next/link";
import { Icon } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";

import { BOARDS } from "@/components/play/boards";
import { Lever } from "@/components/play/lever";
import { useRealtime } from "@/components/realtime-provider";
import { Badge, Button, Chips, Multiplier, Panel, StakeInput } from "@/components/ui";
import type { GameMeta } from "@/lib/games";
import { CREDITS_PER_CHIP, parseChips } from "@shared/chips.mjs";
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

/**
 * Per-game reveal time in milliseconds.
 *
 * Games with something to watch get a window; instant games (dice, limbo) get
 * none, because their whole appeal is the tight loop and an artificial pause
 * would be padding.
 */
const SETTLE_MS: Record<string, number> = {
  slots: 1_400,
  plinko: 1_100,
  wheel: 1_200,
  roulette: 1_200,
  scratch: 900,
  sicbo: 800,
  keno: 700,
  "ride-the-bus": 600,
  baccarat: 800,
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
  /** The in-progress round, for stateful games. */
  round: RoundView | null;
  /** Game-specific bet options, owned by the board. */
  input: Record<string, unknown>;
  setInput: (next: Record<string, unknown>) => void;
  busy: boolean;
  /** Sends an action to an open round (stateful games only). */
  act: (action: Record<string, unknown>) => void;
  stake: number;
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
  /**
   * How long the board is allowed to animate before the controls re-arm.
   *
   * This is what stops "bet, bet, bet" outrunning the reveal: without it a fast
   * player never sees the reels stop or the ball land, and the game becomes a
   * number that changes. It is a FEEL gate, not a security one — the token
   * bucket in src/server/play.ts is what a script hits.
   */
  const [animating, setAnimating] = useState(false);

  const Board = BOARDS[game.key];

  // Guards a double-click while the request is in flight. `busy` state alone is
  // not enough: React batches, and two clicks in the same tick both see the old
  // value.
  const inFlight = useRef(false);

  const stake = parseChips(stakeText) ?? 0;
  const canAfford = stake > 0 && stake <= balance;
  const withinLimits = stake >= config.minBet && stake <= config.maxBet;

  const call = useCallback(
    async (url: string, method: string, body?: unknown) => {
      if (inFlight.current) return null;
      inFlight.current = true;
      setBusy(true);
      setError(null);

      try {
        const response = await fetch(url, {
          method,
          headers: { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });

        const data = await response.json();

        if (!response.ok) {
          setError(data.error ?? "Something went wrong.");
          return null;
        }

        return data;
      } catch {
        setError("Lost connection. Try again.");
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
      const showFor = SETTLE_MS[game.key] ?? 0;
      if (showFor > 0) {
        setAnimating(true);
        setTimeout(() => setAnimating(false), showFor);
      }
      setResult(data);
      setRound(null);
      setFairness(data.fairness);
      setBalance(data.balance);
      // Keeps the header's level bar moving as you play, without a reload.
      if (typeof data.totalWagered === "number") setWagered(data.totalWagered);
      setHistory((current) => [data.multiplier, ...current].slice(0, 20));
    },
    [setBalance, setWagered, game.key],
  );

  const placeBet = useCallback(async () => {
    if (!signedIn || !canAfford || !withinLimits) return;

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
  }, [signedIn, canAfford, withinLimits, game, stake, input, call, applySettled, setBalance]);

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
      if (!busy && !animating && !round) void placeBet();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, animating, round, placeBet]);

  const betLabel = round ? "Round in progress" : game.stateful ? "Deal" : "Bet";

  return (
    <div className="mx-auto max-w-[1400px] px-3 py-5 sm:px-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
          <Icon name="arrowLeft" size={15} /> Lobby
        </Link>
        <Icon name={game.icon} size={26} className="text-coral" />
        <h1 className="text-xl font-black text-ink">{game.name}</h1>
        <Badge tone="sea">{game.edgeLabel}</Badge>
        {!config.enabled ? <Badge tone="berry">Closed</Badge> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        {/* ------------------------------------------------------ bet panel */}
        <Panel className="h-fit space-y-4 lg:sticky lg:top-[4.5rem]">
          <StakeInput
            value={stakeText}
            onChange={setStakeText}
            balance={balance}
            min={config.minBet}
            max={config.maxBet}
            disabled={busy || animating || Boolean(round)}
          />

          {signedIn && game.key === "slots" ? (
            <div className="flex justify-center py-1">
              <Lever
                label="Pull to spin"
                onPull={placeBet}
                disabled={
                  busy || animating || !canAfford || !withinLimits || !config.enabled
                }
              />
            </div>
          ) : signedIn ? (
            <Button
              variant="bet"
              className="w-full py-3.5 text-base"
              onClick={placeBet}
              disabled={
                busy || animating || Boolean(round) || !canAfford || !withinLimits || !config.enabled
              }
            >
              {busy ? "…" : betLabel}
            </Button>
          ) : (
            <Link href="/register" className="block">
              <Button className="w-full py-3.5">Sign up to play</Button>
            </Link>
          )}

          {stake > 0 && !withinLimits ? (
            <p className="text-xs font-bold text-berry">
              Limits: <Chips credits={config.minBet} /> – <Chips credits={config.maxBet} />
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
              {error}
            </p>
          ) : null}

          {result ? (
            <div
              className={cn(
                "animate-pop rounded-xl border p-3 text-center",
                result.profit > 0
                  ? "border-grass/40 bg-grass/10"
                  : result.profit === 0
                    ? "border-line bg-mist"
                    : "border-berry/30 bg-berry/8",
              )}
            >
              <Multiplier value={result.multiplier} className="text-2xl" />
              <p className="mt-0.5">
                <Chips
                  credits={result.profit}
                  showSign
                  className={result.profit > 0 ? "text-grass" : "text-ink-faint"}
                />
              </p>
            </div>
          ) : null}

          {history.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {history.map((multiplier, index) => (
                <span
                  key={index}
                  className={cn(
                    "tnum rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                    multiplier >= 2
                      ? "bg-grass/15 text-grass"
                      : multiplier > 0
                        ? "bg-mist text-ink-soft"
                        : "bg-berry/12 text-berry/80",
                  )}
                >
                  {multiplier.toFixed(2)}×
                </span>
              ))}
            </div>
          ) : null}

        </Panel>

        {/* ---------------------------------------------------------- board */}
        <Panel className="min-h-[420px] p-4 sm:p-6">
          {Board ? (
            <Board
              result={result}
              round={round}
              input={input}
              setInput={setInput}
              busy={busy || animating}
              act={act}
              stake={stake || Number(stakeText) * CREDITS_PER_CHIP || 0}
            />
          ) : (
            <p className="text-sm text-ink-faint">This game has no board yet.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
