"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

import { useRealtime } from "@/components/realtime-provider";
import { useSession } from "@/components/session";
import { Button, Chips, Panel } from "@/components/ui";
import { cn } from "@/lib/utils";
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

/** A table you can walk up to, seen from above with who is sitting at it. */
export function TableCard({
  name,
  seated,
  seats,
  tag,
  onOpen,
  children,
}: {
  name: string;
  seated: number;
  seats: number;
  tag?: ReactNode;
  onOpen: () => void;
  children: ReactNode;
}) {
  const full = seated >= seats;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group panel overflow-hidden p-0 text-left transition-all hover:-translate-y-1 hover:border-line-strong hover:shadow-xl"
    >
      <span className="relative block h-32 bg-mist" aria-hidden>
        <span className="felt-rail absolute inset-x-12 inset-y-7 rounded-full p-1.5">
          <span className="felt-surface block h-full rounded-full" />
        </span>
        {Array.from({ length: seats }, (_, seat) => {
          const angle = ((seat + 0.5) / seats) * Math.PI * 2 + Math.PI / 2;
          return (
            <i
              key={seat}
              className={cn(
                "absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2",
                seat < seated ? "border-coral-deep bg-coral" : "border-dashed border-line-strong bg-paper",
              )}
              style={{ left: `${(50 + Math.cos(angle) * 39).toFixed(2)}%`, top: `${(50 + Math.sin(angle) * 38).toFixed(2)}%` }}
            />
          );
        })}
      </span>
      <span className="block border-t-2 border-line p-4">
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0 truncate text-lg font-black text-ink">{name}</span>
          {tag}
        </span>
        <span className="mt-1 block space-y-0.5 text-sm text-ink-soft">{children}</span>
        <span className="mt-3 flex items-center justify-between text-sm font-bold">
          <span className={seated > 0 ? "text-grass-deep" : "text-ink-faint"}>
            {seated === 0 ? "Empty" : full ? "Full" : `${seated} of ${seats} seated`}
          </span>
          <span className="text-coral-deep group-hover:underline">{full ? "Watch" : "Walk up"}</span>
        </span>
      </span>
    </button>
  );
}
