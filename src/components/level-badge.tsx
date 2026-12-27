"use client";

import { Icon } from "@/components/icons";
import { Chips } from "@/components/ui";
import { levelFor, UNLOCKS, UNLOCK_LABELS } from "@shared/levels.mjs";
import { cn } from "@/lib/utils";

/**
 * Level, and what it unlocks.
 *
 * The level is computed from lifetime turnover on the fly — there is no stored
 * XP to fetch or keep in sync. See shared/levels.mjs.
 */

/** The compact form, for the header. */
export function LevelPip({
  totalWagered,
  levelOverride = null,
  className,
}: {
  totalWagered: number;
  levelOverride?: number | null;
  className?: string;
}) {
  const { level, progress } = levelFor(totalWagered, levelOverride);

  return (
    <span
      className={cn(
        "relative inline-flex h-7 items-center gap-1 overflow-hidden rounded-lg border-2 border-sea/40 bg-sea-wash px-2",
        className,
      )}
      title={`Level ${level}`}
    >
      {/* The fill IS the progress bar — a separate bar in a 28px chip would be
          two pixels tall and unreadable. */}
      <span
        className="absolute inset-y-0 left-0 bg-sea/20"
        style={{ width: `${progress * 100}%` }}
        aria-hidden
      />
      <Icon name="trophy" size={12} className="relative text-sea-deep" />
      <span className="relative tnum text-xs font-black text-sea-deep">{level}</span>
    </span>
  );
}

/** The full panel, for the profile page. */
export function LevelPanel({
  totalWagered,
  levelOverride = null,
}: {
  totalWagered: number;
  levelOverride?: number | null;
}) {
  const { level, name, next, progress, remaining, overridden } = levelFor(totalWagered, levelOverride);

  const unlocks = (Object.keys(UNLOCKS) as Array<keyof typeof UNLOCKS>).map((key) => ({
    key,
    label: UNLOCK_LABELS[key],
    at: UNLOCKS[key],
    open: level >= UNLOCKS[key],
  }));

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">Level</h2>
        <span className="text-xs font-bold text-ink-faint">
          <Chips credits={totalWagered} compact /> wagered
        </span>
      </div>

      <div className="flex items-center gap-3">
        <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border-2 border-sea bg-sea-wash">
          <span className="tnum text-xl font-black leading-none text-sea-deep">{level}</span>
          <Icon name="trophy" size={12} className="mt-0.5 text-sea-deep" />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-lg font-black text-ink">{name}</p>
          {overridden ? (
            <p className="mt-1 text-[11px] text-ink-faint">Set by an operator.</p>
          ) : next ? (
            <>
              <div className="mt-1 h-2 overflow-hidden rounded-full border border-line bg-mist">
                <div
                  className="h-full rounded-full bg-sea transition-[width] duration-500"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] text-ink-faint">
                <Chips credits={remaining} compact /> more wagered to reach level {next.level},{" "}
                {next.name}
              </p>
            </>
          ) : (
            <p className="mt-1 text-[11px] text-ink-faint">Top of the ladder.</p>
          )}
        </div>
      </div>

      <div className="space-y-1 border-t-2 border-line pt-3">
        {unlocks.map((unlock) => (
          <p
            key={unlock.key}
            className={cn(
              "flex items-center gap-2 text-xs font-bold",
              unlock.open ? "text-ink" : "text-ink-faint",
            )}
          >
            <Icon
              name={unlock.open ? "shield" : "close"}
              size={13}
              className={unlock.open ? "text-grass" : "text-ink-faint/60"}
            />
            {unlock.label}
            <span className="ml-auto text-[11px] font-normal">
              {unlock.open ? "unlocked" : `level ${unlock.at}`}
            </span>
          </p>
        ))}
      </div>

      {/* Levelling measures TIME PLAYED, not luck or balance — worth saying,
          because every other number on this page is about winning. */}
      <p className="text-[11px] leading-relaxed text-ink-faint">
        Levels come from how much you have wagered, not how much you have won — losing levels you
        up exactly as fast as winning. Every solo game is available from level 1.
      </p>
    </div>
  );
}
