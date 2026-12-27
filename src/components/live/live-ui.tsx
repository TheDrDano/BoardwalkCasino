"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useRealtime } from "@/components/realtime-provider";
import { useSession } from "@/components/session";
import { Button, Chips, Panel } from "@/components/ui";
import { levelFor, UNLOCKS, wageredForLevel } from "@shared/levels.mjs";

/** Small pieces the live tables share. */

/**
 * Seconds left, counting down from the time the server said was left.
 *
 * `stamp` is anything that changes with each message, so the same amount twice still restarts it.
 */
export function useCountdown(endsIn: number | null | undefined, stamp: unknown): number {
  const [now, setNow] = useState(0);
  const [end, setEnd] = useState(0);

  useEffect(() => {
    const at = performance.now();
    setNow(at);
    setEnd(endsIn == null ? 0 : at + endsIn);
  }, [endsIn, stamp]);

  const running = end > now;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, [running, end]);

  return Math.max(0, (end - now) / 1000);
}

export function TimeBar({ seconds, of }: { seconds: number; of: number }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-mist" aria-hidden>
      <div
        className={seconds < 5 ? "h-full bg-berry" : "h-full bg-sea"}
        style={{ width: `${Math.min(100, (seconds / of) * 100)}%`, transition: "width 100ms linear" }}
      />
    </div>
  );
}

/** Whether this player's level opens a feature. */
export function useUnlocked(feature: keyof typeof UNLOCKS): boolean {
  const { user } = useSession();
  const { totalWagered } = useRealtime();
  if (!user) return false;
  const wagered = Math.max(totalWagered, user.totalWagered);
  return levelFor(wagered, user.levelOverride).level >= UNLOCKS[feature];
}

/**
 * Says what's needed to join, before someone tries and is refused.
 * Shows nothing once they can play.
 */
export function JoinNotice({ feature, what }: { feature: keyof typeof UNLOCKS; what: string }) {
  const { user, status } = useSession();
  const { totalWagered } = useRealtime();
  const unlocked = useUnlocked(feature);

  if (status !== "ready" || unlocked) return null;

  if (!user) {
    return (
      <Panel className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft">Live tables are for players. Sign in to watch and play.</p>
        <span className="flex gap-2">
          <Link href="/login">
            <Button variant="ghost">Sign in</Button>
          </Link>
          <Link href="/register">
            <Button>Make an account</Button>
          </Link>
        </span>
      </Panel>
    );
  }

  const level = UNLOCKS[feature];
  const left = wageredForLevel(level) - Math.max(totalWagered, user.totalWagered);
  return (
    <Panel className="mb-4 border-sunshine/60 bg-sunshine-wash text-sm text-ink">
      <strong>{what} opens at level {level}.</strong> Bet another <Chips credits={left} /> on the solo
      games to get there. You can watch until then.{" "}
      <Link href="/levels" className="font-bold text-sea-deep underline">
        See the levels
      </Link>
    </Panel>
  );
}
