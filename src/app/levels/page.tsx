import type { Metadata } from "next";
import Link from "next/link";

import { Icon } from "@/components/icons";
import { Badge, Chips, Panel } from "@/components/ui";
import { currentUser } from "@/server/auth";
import { LEVELS, levelFor, UNLOCKS, UNLOCK_LABELS } from "@shared/levels.mjs";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Levels",
  description: "The whole ladder: what each level costs and what it opens up.",
};

export const dynamic = "force-dynamic";

/** Level -> the things that unlock at it, so each rung can list its own rewards. */
const UNLOCKS_BY_LEVEL = (Object.keys(UNLOCKS) as Array<keyof typeof UNLOCKS>).reduce(
  (map, key) => {
    const level = UNLOCKS[key];
    map[level] = [...(map[level] ?? []), UNLOCK_LABELS[key]];
    return map;
  },
  {} as Record<number, string[]>,
);

export default async function LevelsPage() {
  const user = await currentUser();
  const me = user ? levelFor(user.totalWagered, user.levelOverride) : null;

  return (
    <div className="mx-auto max-w-3xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Levels</h1>
      <p className="mb-6 max-w-xl text-sm leading-relaxed text-ink-soft">
        Levels come from how much you have <strong className="text-ink">wagered</strong>, not how
        much you have won — losing levels you up exactly as fast as winning. Every solo game is
        open from level 1.
      </p>

      {me ? (
        <Panel className="mb-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border-2 border-sea bg-sea-wash">
              <span className="tnum text-xl font-black leading-none text-sea-deep">{me.level}</span>
              <Icon name="trophy" size={12} className="mt-0.5 text-sea-deep" />
            </span>

            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-lg font-black text-ink">
                {me.name}
                {me.overridden ? <Badge tone="coral">set by an operator</Badge> : null}
              </p>
              <p className="text-xs text-ink-faint">
                <Chips credits={me.wagered} compact /> wagered
                {me.next && !me.overridden ? (
                  <>
                    {" · "}
                    <Chips credits={me.remaining} compact /> more to level {me.next.level}
                  </>
                ) : null}
              </p>
            </div>
          </div>
        </Panel>
      ) : (
        <Panel className="mb-6 text-center text-sm text-ink-soft">
          <Link href="/register" className="font-bold text-sea hover:underline">
            Make an account
          </Link>{" "}
          to start levelling.
        </Panel>
      )}

      <Panel className="p-0">
        {LEVELS.map((entry: { level: number; name: string; wagered: number }) => {
          const reached = me ? me.level >= entry.level : false;
          const current = me ? me.level === entry.level : false;
          const unlocks = UNLOCKS_BY_LEVEL[entry.level] ?? [];

          return (
            <div
              key={entry.level}
              className={cn(
                "flex items-center gap-3 border-b-2 border-line px-4 py-3 last:border-0",
                current ? "bg-sea-wash" : reached ? "bg-grass-wash/40" : "",
              )}
            >
              <span
                className={cn(
                  "tnum flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 text-sm font-black",
                  current
                    ? "border-sea bg-paper text-sea-deep"
                    : reached
                      ? "border-grass bg-paper text-grass"
                      : "border-line bg-mist text-ink-faint",
                )}
              >
                {entry.level}
              </span>

              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "text-sm font-black",
                    reached ? "text-ink" : "text-ink-faint",
                  )}
                >
                  {entry.name}
                </p>
                {unlocks.length > 0 ? (
                  <p className="text-[11px] font-bold text-coral-deep">
                    Unlocks: {unlocks.join(" · ")}
                  </p>
                ) : (
                  <p className="text-[11px] text-ink-faint">No new unlocks</p>
                )}
              </div>

              <div className="shrink-0 text-right">
                <p className="tnum text-xs font-bold text-ink">
                  {entry.wagered === 0 ? (
                    "start"
                  ) : (
                    <Chips credits={entry.wagered} compact />
                  )}
                </p>
                <p className="text-[10px] uppercase tracking-wide text-ink-faint">
                  {entry.wagered === 0 ? "" : "wagered"}
                </p>
              </div>

              {reached ? (
                <Icon name="shield" size={16} className="shrink-0 text-grass" />
              ) : (
                <span className="w-4 shrink-0" />
              )}
            </div>
          );
        })}
      </Panel>

      <p className="mt-4 text-[11px] leading-relaxed text-ink-faint">
        The early rungs are close together on purpose — levels 2 and 3 are meant to be passed in an
        evening, not ground for. The gates exist because the live tables are shared (an empty seat
        holds up five other people) and because the draws pay a fixed pool, which a pile of fresh
        accounts could otherwise farm. An operator can grant a level directly; doing so never adds
        turnover, so it cannot inflate a leaderboard.
      </p>
    </div>
  );
}
