/**
 * Player levels.
 *
 * ============================================================================
 * LEVEL IS DERIVED FROM `users.total_wagered`. THERE IS NO XP COLUMN.
 * ============================================================================
 *
 * The obvious design is an `xp` column incremented on every settled bet. That
 * is a second counter for something already counted, and the two will drift:
 * a refunded round, a replayed migration or a missed increment leaves a player
 * whose level does not match their history, and there is no way to tell which
 * number is right.
 *
 * Total wagered is already maintained by the wallet in the same transaction as
 * the bet, and it is exactly the quantity a level is supposed to represent —
 * how much you have played, not how much you have won. Deriving means a level
 * can never be wrong, only recomputed.
 *
 * It also means levelling is NOT pay-to-win: you cannot buy tokens (there is
 * nothing to buy them with), and winning does not level you up any faster than
 * losing does. It measures time at the tables.
 *
 * ============================================================================
 * WHAT LEVELS GATE, AND WHY ANYTHING IS GATED AT ALL
 * ============================================================================
 *
 * Not to create a grind. Two real reasons:
 *
 *  - The live tables are shared. A player who has never placed a bet sitting
 *    down at a six-handed poker table costs five other people their time when
 *    they immediately leave. A small amount of play first is a reasonable ask.
 *  - The sweepstakes pay a fixed pool from the house. Gating entry at level 2
 *    means a freshly-made account cannot be one of fifty entries farming a
 *    draw, which is the obvious way to game a prize pool.
 *
 * Every one of the twenty solo games is available from level 1, with no gate at
 * all. Nothing you can already do is ever taken away.
 */

import { CREDITS_PER_CHIP } from "./chips.mjs";

const T = (tokens) => tokens * CREDITS_PER_CHIP;

/**
 * The ladder. `wagered` is the lifetime turnover needed to reach the level.
 *
 * The early steps are deliberately close together — the point of level 2 and 3
 * is to be passed in an evening, not to be ground for. The later ones stretch
 * out because by then the level is a badge rather than a gate.
 */
export const LEVELS = [
  { level: 1, name: "Newcomer", wagered: 0 },
  { level: 2, name: "Regular", wagered: T(5_000) },
  { level: 3, name: "Pier Local", wagered: T(20_000) },
  { level: 4, name: "Boardwalker", wagered: T(50_000) },
  { level: 5, name: "High Roller", wagered: T(120_000) },
  { level: 6, name: "Sharp", wagered: T(300_000) },
  { level: 7, name: "Card Counter", wagered: T(700_000) },
  { level: 8, name: "Pit Boss", wagered: T(1_500_000) },
  { level: 9, name: "Whale", wagered: T(3_500_000) },
  { level: 10, name: "Legend of the Pier", wagered: T(8_000_000) },
];

/**
 * What unlocks where.
 *
 * ONE TABLE, READ BY BOTH THE SERVER AND THE UI. A gate enforced in the
 * realtime service but not shown in the lobby is a locked door with no sign on
 * it, and a sign with no door behind it is worse.
 */
export const UNLOCKS = {
  /** Entering the daily and weekly draws. */
  sweepstakes: 2,
  /** Crash and live roulette — shared rounds, but nobody is waiting on you. */
  liveRounds: 3,
  /**
   * Hold'em and live blackjack — SEATED tables, where an empty chair and a
   * player who leaves mid-hand costs everyone else real time.
   */
  liveTables: 5,
};

export const UNLOCK_LABELS = {
  sweepstakes: "Daily and weekly draws",
  liveRounds: "Crash and Live Roulette",
  liveTables: "Poker and Live Blackjack",
};

/**
 * Resolves a level from lifetime turnover, or from an operator override.
 *
 * An override REPLACES the ladder rather than adding to it: the account is that
 * level regardless of turnover. It does not touch total_wagered, so the
 * leaderboards, the sweepstakes weighting and the player's own history stay
 * truthful — granting access and inventing play are different things, and only
 * one of them is reversible.
 *
 * @param {number} totalWagered credits
 * @param {number|null} [override] operator-set level, or null/undefined
 */
export function levelFor(totalWagered, override = null) {
  const wagered = Math.max(0, Number(totalWagered) || 0);

  let current = LEVELS[0];

  if (override != null) {
    current = LEVELS.find((entry) => entry.level === Number(override)) ?? LEVELS[0];

    const nextForced = LEVELS.find((entry) => entry.level === current.level + 1) ?? null;
    return {
      level: current.level,
      name: current.name,
      wagered,
      next: nextForced,
      // An overridden account has no meaningful progress toward the next rung —
      // it did not climb to this one. Showing a half-full bar would be a lie
      // about how it got there.
      progress: 1,
      remaining: 0,
      overridden: true,
    };
  }

  for (const entry of LEVELS) {
    if (wagered >= entry.wagered) current = entry;
    else break;
  }

  const next = LEVELS.find((entry) => entry.level === current.level + 1) ?? null;

  // Progress toward the NEXT level, not through the whole ladder — a bar that
  // creeps a pixel a week is not a progress bar.
  const span = next ? next.wagered - current.wagered : 0;
  const into = next ? wagered - current.wagered : 0;

  return {
    level: current.level,
    name: current.name,
    wagered,
    next,
    /** 0..1 toward the next level; 1 at the top of the ladder. */
    progress: next ? Math.min(1, span > 0 ? into / span : 1) : 1,
    remaining: next ? Math.max(0, next.wagered - wagered) : 0,
    overridden: false,
  };
}

/** Does this account unlock the named feature? */
export function hasUnlock(totalWagered, feature, override = null) {
  return levelFor(totalWagered, override).level >= (UNLOCKS[feature] ?? 1);
}

/** The turnover needed to reach a level, for "you need X more" messages. */
export function wageredForLevel(level) {
  return LEVELS.find((entry) => entry.level === level)?.wagered ?? 0;
}
