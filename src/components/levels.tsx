"use client";

import Link from "next/link";

import { Icon } from "@/components/icons";
import { linkButton } from "@/components/link-button";
import { Page, PageHero } from "@/components/page";
import { useRealtime } from "@/components/realtime-provider";
import { useSession } from "@/components/session";
import { Badge, Chips, Panel } from "@/components/ui";
import { cn } from "@/lib/utils";
import { LEVELS, levelFor, UNLOCKS, UNLOCK_LABELS } from "@shared/levels.mjs";

/** Level -> the things that unlock at it, so each rung can list its own rewards. */
const UNLOCKS_BY_LEVEL = (Object.keys(UNLOCKS) as Array<keyof typeof UNLOCKS>).reduce(
  (map, key) => {
    const level = UNLOCKS[key];
    map[level] = [...(map[level] ?? []), UNLOCK_LABELS[key]];
    return map;
  },
  {} as Record<number, string[]>,
);

export function Levels() {
  const { user, status } = useSession();
  const { totalWagered } = useRealtime();
  const me = user ? levelFor(Math.max(totalWagered, user.totalWagered), user.levelOverride) : null;

  return (
    <Page>
      <PageHero
        title="Levels"
        lead="You go up by betting, whether you win or lose. Every solo game is open from level 1."
      />

      {me ? (
        <Panel className="flex flex-wrap items-center gap-5 p-5">
          <span className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl border-2 border-sea bg-sea-wash text-sea-deep">
            <span className="tnum text-3xl font-black leading-none">{me.level}</span>
            <Icon name="trophy" size={16} className="mt-1" />
          </span>
          <div className="min-w-[220px] flex-1">
            <p className="flex flex-wrap items-center gap-2 text-2xl font-black text-ink">
              {me.name}
              {me.overridden ? <Badge tone="coral">Set by the staff</Badge> : null}
            </p>
            {me.next && !me.overridden ? (
              <>
                <div className="mt-3 h-3 overflow-hidden rounded-full border border-line bg-mist">
                  <div className="h-full rounded-full bg-sea" style={{ width: `${me.progress * 100}%` }} />
                </div>
                <p className="mt-2 text-sm text-ink-soft">
                  <Chips credits={me.remaining} compact /> more in bets to reach level {me.next.level},{" "}
                  {me.next.name}.
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">
                <Chips credits={me.wagered} compact /> wagered so far.
              </p>
            )}
          </div>
        </Panel>
      ) : status === "ready" ? (
        <Panel className="flex flex-wrap items-center justify-between gap-4 p-5">
          <p className="font-bold text-ink">Make an account to start at level 1.</p>
          <Link href="/register" className={linkButton.primary}>
            Make an account
          </Link>
        </Panel>
      ) : null}

      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {LEVELS.map((entry: { level: number; name: string; wagered: number }) => {
          const reached = me ? me.level >= entry.level : false;
          const current = me?.level === entry.level;
          const unlocks = UNLOCKS_BY_LEVEL[entry.level] ?? [];
          return (
            <li
              key={entry.level}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex flex-col rounded-card border-2 p-4",
                current ? "border-sea bg-sea-wash" : reached ? "border-grass/50 bg-paper" : "border-line bg-paper",
              )}
            >
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    "tnum flex h-10 w-10 items-center justify-center rounded-xl text-lg font-black",
                    current ? "bg-sea text-white" : reached ? "bg-grass text-white" : "bg-mist text-ink-faint",
                  )}
                >
                  {entry.level}
                </span>
                {reached ? (
                  <Icon name="shield" size={18} className="text-grass" title="Reached" />
                ) : (
                  <Icon name="lock" size={18} className="text-ink-faint" title="Not reached yet" />
                )}
              </div>
              <p className="mt-3 font-black text-ink">{entry.name}</p>
              <p className="text-sm text-ink-soft">
                {entry.wagered === 0 ? "Where everybody starts" : (
                  <>
                    <Chips credits={entry.wagered} compact /> in bets
                  </>
                )}
              </p>
              {unlocks.length > 0 ? (
                <p className="mt-3 border-t-2 border-line pt-2 text-sm font-bold text-coral-deep">
                  Opens {unlocks.join(", ")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ol>

      <p className="max-w-2xl text-sm leading-relaxed text-ink-soft">
        The live tables open later because they&apos;re shared: an empty seat holds everybody else up.
        The draws need level 2, so nobody can enter them with a pile of new accounts.
      </p>
    </Page>
  );
}
