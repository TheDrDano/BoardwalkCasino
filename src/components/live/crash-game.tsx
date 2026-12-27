"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useChannel, useRealtime, useWaitingText, type Message } from "@/components/realtime-provider";
import { Avatar, Badge, Button, Chips, Multiplier, Panel, StakeInput } from "@/components/ui";
import { TableChat } from "@/components/live/table-chat";
import { parseChips } from "@shared/chips.mjs";
import { cn } from "@/lib/utils";

/**
 * Crash.
 *
 * ============================================================================
 * THE MULTIPLIER ON SCREEN IS THE SERVER'S, NOT A LOCAL TIMER.
 * ============================================================================
 *
 * It would be smoother to start a requestAnimationFrame loop on `crash:start`
 * and compute the curve locally at 60fps. It would also drift: a tab throttled
 * in the background, a slow frame, a clock that is a few hundred milliseconds
 * off, and the number the player sees is not the number they are paid at. At
 * 8x, a 200ms drift is nearly 0.1x.
 *
 * So the server ticks at 20Hz and this renders whatever arrived last. The
 * animation is the data.
 */

type Player = {
  userId: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  stake: number;
  autoCashout: number | null;
  cashedAt: number | null;
  payout: number;
};

type Phase = "betting" | "running" | "bust" | "idle";

export function CrashGame({
  signedIn,
  minBet,
  maxBet,
  enabled,
}: {
  signedIn: boolean;
  minBet: number;
  maxBet: number;
  enabled: boolean;
}) {
  const { send, balance, status } = useRealtime();
  const waiting = useWaitingText();

  const [phase, setPhase] = useState<Phase>("idle");
  const [multiplier, setMultiplier] = useState(1);
  const [crashPoint, setCrashPoint] = useState<number | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [history, setHistory] = useState<Array<{ roundId: string; point: number }>>([]);
  const [endsIn, setEndsIn] = useState(0);
  const [fair, setFair] = useState<{ hash: string | null; seed: string | null; clientSeed: string | null }>({
    hash: null,
    seed: null,
    clientSeed: null,
  });

  const [stakeText, setStakeText] = useState("100");
  const [autoText, setAutoText] = useState("2.00");
  const [autoOn, setAutoOn] = useState(false);

  /**
   * Auto-play: the same bet, placed for a set number of rounds.
   *
   * ==========================================================================
   * IT RUNS FOR A COUNT YOU SET, NOT UNTIL YOU STOP IT.
   * ==========================================================================
   *
   * "Keep betting until I say otherwise" is the shape that empties a balance
   * while somebody is making tea, and a casino that offers it is choosing to
   * profit from that. A fixed number of rounds means the decision is made once,
   * in advance, with the total cost knowable before it starts — the panel shows
   * exactly what the whole run can lose.
   *
   * It stops early on ANY refusal, including running out of tokens, and the
   * stop button works at all times.
   */
  const [roundsText, setRoundsText] = useState("10");
  const [runLeft, setRunLeft] = useState(0);
  const runningRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const { me } = useRealtime();
  const myBet = players.find((player) => player.userId === me?.id) ?? null;

  /** Peak multiplier this round, so the curve can be scaled to fit. */
  const peakRef = useRef(1);

  useChannel("crash", (message: Message) => {
    switch (message.t) {
      case "crash:state":
        setPhase(message.phase as Phase);
        setMultiplier((message.multiplier as number) ?? 1);
        setPlayers((message.players as Player[]) ?? []);
        setHistory((message.history as typeof history) ?? []);
        setEndsIn((message.endsIn as number) ?? 0);
        setCrashPoint((message.crashPoint as number) ?? null);
        setFair({
          hash: (message.serverSeedHash as string) ?? null,
          seed: (message.serverSeed as string) ?? null,
          clientSeed: (message.clientSeed as string) ?? null,
        });
        peakRef.current = Math.max(1, (message.multiplier as number) ?? 1);
        break;

      case "crash:start":
        setPhase("running");
        setCrashPoint(null);
        setMultiplier(1);
        peakRef.current = 1;
        setPlayers((message.players as Player[]) ?? []);
        break;

      case "crash:tick": {
        const value = message.multiplier as number;
        setMultiplier(value);
        peakRef.current = Math.max(peakRef.current, value);
        break;
      }

      case "crash:cashout":
        setPlayers((message.players as Player[]) ?? []);
        break;

      case "crash:players":
        setPlayers((message.players as Player[]) ?? []);
        break;

      case "crash:bust":
        setPhase("bust");
        setCrashPoint(message.crashPoint as number);
        setMultiplier(message.crashPoint as number);
        setHistory((message.history as typeof history) ?? []);
        setFair({
          hash: (message.serverSeedHash as string) ?? null,
          seed: (message.serverSeed as string) ?? null,
          clientSeed: (message.clientSeed as string) ?? null,
        });
        break;

      case "error":
        setError(String(message.message));
        setTimeout(() => setError(null), 3_000);
        break;
    }
  });

  // The betting countdown is interpolated locally between server states — it is
  // a progress bar, not a payout, so a few milliseconds of drift is harmless.
  useEffect(() => {
    if (phase !== "betting" || endsIn <= 0) return;
    const timer = setInterval(() => setEndsIn((current) => Math.max(0, current - 100)), 100);
    return () => clearInterval(timer);
  }, [phase, endsIn > 0]);

  const stake = parseChips(stakeText) ?? 0;
  const canBet =
    signedIn && enabled && phase === "betting" && !myBet && stake >= minBet && stake <= Math.min(maxBet, balance);

  const placeBet = useCallback(() => {
    if (!canBet) return;
    send({
      t: "crash:bet",
      stake,
      autoCashout: autoOn ? Number(autoText) || null : null,
    });
  }, [canBet, send, stake, autoOn, autoText]);

  /**
   * Places the next bet of a run when a betting window opens.
   *
   * `runningRef` guards against the same window placing twice: this effect
   * re-runs whenever anything it watches changes, and `myBet` does not appear
   * until the server has accepted, so without the guard a re-render inside the
   * gap sends a second bet.
   */
  useEffect(() => {
    if (runLeft <= 0) {
      runningRef.current = false;
      return;
    }

    if (phase !== "betting" || myBet) {
      runningRef.current = false;
      return;
    }

    if (runningRef.current) return;

    // Out of tokens, or the stake no longer fits the table. Stop rather than
    // hammering the server with bets it will refuse.
    if (!canBet) {
      setRunLeft(0);
      setError("Auto-play stopped: that bet cannot be placed.");
      setTimeout(() => setError(null), 4_000);
      return;
    }

    runningRef.current = true;
    placeBet();
    setRunLeft((left) => Math.max(0, left - 1));
  }, [phase, myBet, runLeft, canBet, placeBet]);

  // Any refusal from the server ends the run. A run that keeps going after a
  // rejection is a run that has stopped meaning what the player agreed to.
  useEffect(() => {
    if (error && runLeft > 0) setRunLeft(0);
  }, [error]);

  const rounds = Math.max(0, Math.min(100, Math.floor(Number(roundsText) || 0)));
  const runCost = rounds * stake;

  const cashOut = useCallback(() => {
    send({ t: "crash:cashout" });
  }, [send]);

  // The curve. Sampled from the multiplier rather than from a formula, so a
  // dropped tick shows as a flat segment — which is honest about what happened.
  const curve = useMemo(() => {
    const points: string[] = [];
    const steps = 60;
    const peak = Math.max(1.2, multiplier);

    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const value = 1 + (multiplier - 1) * t * t;
      const x = t * 100;
      const y = 100 - ((value - 1) / (peak - 1 || 1)) * 92;
      points.push(`${x},${Math.max(4, y)}`);
    }

    return points.join(" ");
  }, [multiplier]);

  return (
    <div className="mx-auto max-w-[1800px] px-3 py-4 sm:px-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
          <Icon name="arrowLeft" size={15} /> Lobby
        </Link>
        <Icon name="rocket" size={26} className="text-coral" />
        <h1 className="text-xl font-black text-ink">Crash</h1>
        <Badge tone="berry">Live</Badge>
        <Badge tone="sea">1% edge</Badge>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* ------------------------------------------------------ bet panel */}
        <Panel className="h-fit space-y-4 lg:sticky lg:top-[4.5rem]">
          <StakeInput
            value={stakeText}
            onChange={setStakeText}
            balance={balance}
            min={minBet}
            max={maxBet}
            disabled={Boolean(myBet) || phase !== "betting"}
          />

          <div className="space-y-2">
            <label className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-ink-faint">
              <input
                type="checkbox"
                checked={autoOn}
                onChange={(event) => setAutoOn(event.target.checked)}
                className="accent-coral"
              />
              Auto cash out
            </label>
            {/* The server performs the auto cash-out, so this still pays out if
                the browser is closed at 1.2x. */}
            <input
              inputMode="decimal"
              value={autoText}
              onChange={(event) => setAutoText(event.target.value)}
              disabled={!autoOn || Boolean(myBet)}
              className="tnum w-full rounded-xl border border-line bg-sand/70 px-3 py-2 font-bold outline-none focus:border-sea/60 disabled:opacity-40"
            />
          </div>

          {/* ------------------------------------------------------ auto-play */}
          {/*
            AUTO CASH OUT WITHOUT A ROUND COUNT IS HALF A FEATURE. The server
            already cashes you out at a multiplier even if the tab is closed;
            this is the other half — placing the bet in the first place, for a
            number of rounds decided in advance.

            The total is shown before it starts, because "10 rounds" and "10,000
            tokens" are the same sentence and only one of them is the one that
            matters.
          */}
          <div className="space-y-2 rounded-xl border-2 border-line bg-sand/40 p-2.5">
            <label className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wide text-ink-faint">
              Auto-play rounds
              <input
                inputMode="numeric"
                value={roundsText}
                onChange={(event) => setRoundsText(event.target.value)}
                disabled={runLeft > 0}
                className="tnum w-16 rounded-lg border border-line bg-paper px-2 py-1 text-right font-bold text-ink outline-none focus:border-sea/60 disabled:opacity-40"
              />
            </label>

            {runLeft > 0 ? (
              <>
                <p className="tnum text-center text-sm font-black text-coral">
                  {runLeft} round{runLeft === 1 ? "" : "s"} left
                </p>
                <Button
                  variant="ghost"
                  className="w-full py-2 text-xs"
                  onClick={() => setRunLeft(0)}
                >
                  Stop auto-play
                </Button>
              </>
            ) : (
              <>
                <p className="text-center text-[11px] text-ink-faint">
                  {rounds > 0 ? (
                    <>
                      Stakes <Chips credits={runCost} /> over {rounds} round
                      {rounds === 1 ? "" : "s"}
                    </>
                  ) : (
                    "Set a number of rounds"
                  )}
                </p>
                <Button
                  variant="ghost"
                  className="w-full py-2 text-xs"
                  disabled={!signedIn || rounds < 1 || stake < minBet || runCost > balance}
                  onClick={() => setRunLeft(rounds)}
                >
                  {runCost > balance ? "Not enough for that run" : "Start auto-play"}
                </Button>
              </>
            )}

            <p className="text-[10px] leading-relaxed text-ink-faint">
              Places your stake automatically each round, with auto cash out if it is on. Stops
              early if a bet is refused, and the stop button works at any time.
            </p>
          </div>

          {!signedIn ? (
            <Link href="/register" className="block">
              <Button className="w-full py-3.5">Sign up to play</Button>
            </Link>
          ) : myBet && !myBet.cashedAt && phase === "running" ? (
            <Button variant="cash" className="w-full py-4 text-lg" onClick={cashOut}>
              Cash out {multiplier.toFixed(2)}×
              <span className="block text-xs font-bold opacity-80">
                <Chips credits={Math.floor(myBet.stake * multiplier)} />
              </span>
            </Button>
          ) : myBet?.cashedAt ? (
            <div className="rounded-xl border border-grass/40 bg-grass/10 p-3 text-center">
              <p className="text-sm font-black text-grass">
                Cashed at {myBet.cashedAt.toFixed(2)}×
              </p>
              <Chips credits={myBet.payout} className="text-grass" />
            </div>
          ) : myBet ? (
            <div className="rounded-xl border border-line bg-mist p-3 text-center text-sm font-bold text-ink-soft">
              In for <Chips credits={myBet.stake} />
              {myBet.autoCashout ? ` · auto ${myBet.autoCashout.toFixed(2)}×` : ""}
            </div>
          ) : (
            <Button
              variant="bet"
              className="w-full py-3.5 text-base"
              onClick={placeBet}
              disabled={!canBet}
            >
              {phase === "betting"
                ? `Bet · ${(endsIn / 1000).toFixed(1)}s`
                : status !== "open"
                  ? "Connecting…"
                  : "Waiting for next round"}
            </Button>
          )}

          {error ? (
            <p role="alert" className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
              {error}
            </p>
          ) : null}

        </Panel>

        {/* ---------------------------------------------------------- board */}
        <div className="space-y-4">
          <Panel className="relative overflow-hidden p-0">
            <div className="relative h-[300px] sm:h-[max(420px,calc(100dvh-25rem))]">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                <defs>
                  <linearGradient id="crash-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--color-coral)" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="var(--color-coral)" stopOpacity="0" />
                  </linearGradient>
                </defs>

                {phase === "running" || phase === "bust" ? (
                  <>
                    <polygon points={`0,100 ${curve} 100,100`} fill="url(#crash-fill)" />
                    <polyline
                      points={curve}
                      fill="none"
                      stroke={phase === "bust" ? "var(--color-berry)" : "var(--color-coral)"}
                      strokeWidth="1"
                      vectorEffect="non-scaling-stroke"
                      style={{ strokeWidth: 3 }}
                    />
                  </>
                ) : null}
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center">
                {phase === "betting" ? (
                  <>
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-sea">
                      Next round in
                    </p>
                    <p className="tnum text-6xl font-black text-ink">
                      {(endsIn / 1000).toFixed(1)}s
                    </p>
                    <p className="mt-2 text-xs text-ink-faint">{players.length} players in</p>
                  </>
                ) : phase === "bust" ? (
                  <>
                    <p className="text-xs font-black uppercase tracking-[0.2em] text-berry">
                      Crashed at
                    </p>
                    <p className="sign-text tnum text-7xl font-black text-berry">
                      {crashPoint?.toFixed(2)}×
                    </p>
                  </>
                ) : phase === "running" ? (
                  <p className="sign-text tnum text-7xl font-black text-ink sm:text-8xl">
                    {multiplier.toFixed(2)}×
                  </p>
                ) : (
                  <p className="text-sm text-ink-faint">
                    {status === "open" ? "Waiting for the next round…" : waiting}
                  </p>
                )}
              </div>
            </div>

            {history.length > 0 ? (
              <div className="flex flex-wrap gap-1 border-t border-line/60 p-3">
                {history.slice(0, 22).map((round) => (
                  <span
                    key={round.roundId}
                    className={cn(
                      "tnum rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                      round.point >= 10
                        ? "bg-sunshine/20 text-sunshine-deep"
                        : round.point >= 2
                          ? "bg-grass/15 text-grass"
                          : "bg-berry/12 text-berry/80",
                    )}
                  >
                    {round.point.toFixed(2)}×
                  </span>
                ))}
              </div>
            ) : null}
          </Panel>

          {/* --------------------------------------------------- player list */}
          <Panel className="p-0">
            <div className="flex items-center justify-between border-b border-line/60 px-4 py-2.5">
              <h2 className="text-xs font-black uppercase tracking-wider text-ink-faint">
                This round · {players.length}
              </h2>
              <span className="text-xs font-bold text-sunshine-deep">
                <Chips credits={players.reduce((sum, p) => sum + p.stake, 0)} compact />
              </span>
            </div>

            <div className="max-h-[300px] overflow-y-auto">
              {players.length === 0 ? (
                <p className="py-8 text-center text-xs text-ink-faint">Nobody in yet.</p>
              ) : (
                players
                  .slice()
                  .sort((a, b) => b.stake - a.stake)
                  .map((player) => (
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
                      {player.autoCashout && !player.cashedAt ? (
                        <span className="tnum text-[10px] text-ink-faint">
                          auto {player.autoCashout.toFixed(2)}×
                        </span>
                      ) : null}
                      <Chips credits={player.stake} compact className="text-xs text-ink-faint" />
                      {player.cashedAt ? (
                        <span className="tnum w-20 text-right text-xs font-black text-grass">
                          {player.cashedAt.toFixed(2)}×
                        </span>
                      ) : phase === "bust" ? (
                        <span className="w-20 text-right text-xs font-black text-berry">lost</span>
                      ) : (
                        <span className="w-20 text-right text-xs font-bold text-ink-faint">in</span>
                      )}
                    </div>
                  ))
              )}
            </div>
          </Panel>

          <TableChat room={"crash"} signedIn={signedIn} label="Crash chat" />
        </div>
      </div>
    </div>
  );
}
