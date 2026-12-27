/**
 * Free-token rewards: the Daily Cache, and the daily and weekly sweepstakes.
 *
 * ============================================================================
 * THE ONLY WAYS TOKENS ENTER THE ECONOMY
 * ============================================================================
 *
 * Signup, the safety-net bonus, the Daily Cache, the two sweepstakes, and an
 * operator adjustment. That is the complete list, and it is worth keeping short
 * — every one of them is inflation, and a play-money economy with unbounded
 * inflation stops having stakes within a week.
 *
 * The four escalate on purpose, so there is always a bigger thing to come back
 * for:
 *
 *   safety-net bonus    1,000        only if you are nearly broke
 *   Daily Cache         2,000-40,000 every day, everyone, randomised
 *   daily sweepstakes   60,000 pool  split between three winners
 *   weekly sweepstakes  400,000 pool split between five
 *
 * Plain .mjs because the sweepstakes are drawn by the realtime service (no
 * build step) and the cache is claimed through the Next app — same reason as
 * shared/fair.mjs.
 */

import { CREDITS_PER_CHIP } from "./chips.mjs";

const T = (tokens) => tokens * CREDITS_PER_CHIP;

/* -------------------------------------------------------------------------- */
/* Daily Cache                                                                 */
/* -------------------------------------------------------------------------- */

export const CACHE_COOLDOWN_MS = 20 * 60 * 60 * 1000;

/**
 * The cooldown is 20 HOURS, NOT 24.
 *
 * A 24-hour timer punishes you for playing at the same time each day: claim at
 * 19:00 and tomorrow's claim is at 19:00, so if you sit down at 18:45 you have
 * to wait or drift later every single day. 20 hours means the window always
 * comes round before the same time next day, and the streak stays alive without
 * anyone setting an alarm.
 */
export const CACHE_STREAK_GRACE_MS = 44 * 60 * 60 * 1000;

/**
 * The reward tiers. `weight` is out of 1,000.
 *
 * Heavily bottom-weighted: the median claim is small and the top tier is rare
 * enough to be worth talking about in chat. A flat "here are 10,000 tokens"
 * pays the same in expectation and nobody ever mentions it.
 */
export const CACHE_TIERS = [
  { key: "shells", label: "Handful of shells", weight: 420, tokens: 2_000 },
  { key: "bucket", label: "Bucket of tokens", weight: 300, tokens: 5_000 },
  { key: "crate", label: "BIG Studio crate", weight: 180, tokens: 10_000 },
  { key: "chest", label: "Pier chest", weight: 78, tokens: 18_000 },
  { key: "jackpot", label: "Sunken treasure", weight: 22, tokens: 40_000 },
];

const CACHE_TOTAL_WEIGHT = CACHE_TIERS.reduce((sum, tier) => sum + tier.weight, 0);

if (CACHE_TOTAL_WEIGHT !== 1000) {
  throw new Error(`cache tier weights must sum to 1000, got ${CACHE_TOTAL_WEIGHT}`);
}

/** Consecutive-day multiplier, capped so a long streak cannot run away. */
export function streakMultiplier(streak) {
  return Math.min(1 + Math.max(0, streak - 1) * 0.1, 2);
}

/**
 * Rolls a cache from a float in [0, 1).
 *
 * The float comes from the player's own seed pair, so the reward is provably
 * fair exactly like a bet — a free reward that used `Math.random()` would be
 * the one unverifiable number in the product.
 *
 * @param {number} roll
 * @param {number} streak
 */
export function rollCache(roll, streak) {
  let cursor = Math.floor(roll * CACHE_TOTAL_WEIGHT);

  for (const tier of CACHE_TIERS) {
    if (cursor < tier.weight) {
      const multiplier = streakMultiplier(streak);
      return {
        tier: tier.key,
        label: tier.label,
        baseCredits: T(tier.tokens),
        multiplier,
        credits: Math.floor(T(tier.tokens) * multiplier),
      };
    }
    cursor -= tier.weight;
  }

  // Unreachable while the weights sum to 1,000, which is asserted above.
  const last = CACHE_TIERS[CACHE_TIERS.length - 1];
  return {
    tier: last.key,
    label: last.label,
    baseCredits: T(last.tokens),
    multiplier: 1,
    credits: T(last.tokens),
  };
}

/* -------------------------------------------------------------------------- */
/* Sweepstakes                                                                 */
/* -------------------------------------------------------------------------- */

/** One ticket per 500 tokens wagered, in any game, solo or live. */
export const TICKET_COST = T(500);

export const SWEEPSTAKES = {
  daily: {
    label: "Daily Draw",
    windowMs: 24 * 60 * 60 * 1000,
    prizePool: T(60_000),
    /** Basis points of the pool per place. Must sum to 10,000. */
    splits: [5_000, 3_000, 2_000],
  },
  weekly: {
    label: "Weekly Draw",
    windowMs: 7 * 24 * 60 * 60 * 1000,
    prizePool: T(400_000),
    splits: [4_000, 2_500, 1_500, 1_200, 800],
  },
};

for (const [kind, config] of Object.entries(SWEEPSTAKES)) {
  const total = config.splits.reduce((sum, bp) => sum + bp, 0);
  if (total !== 10_000) throw new Error(`${kind} splits must sum to 10000, got ${total}`);
}

/** How many tickets a given amount of wagering earns. */
export const ticketsFor = (wageredCredits) => Math.floor(wageredCredits / TICKET_COST);

/**
 * Picks winners, weighted by tickets, WITHOUT replacement.
 *
 * ============================================================================
 * MORE TICKETS MEANS BETTER ODDS, NOT A GUARANTEED WIN.
 * ============================================================================
 *
 * The naive implementation sorts by ticket count and pays the top N, which is
 * not a sweepstake — it is a wagering leaderboard, and it hands every prize to
 * whoever has the deepest balance forever. Weighted sampling means a player
 * with 5 tickets genuinely can beat one with 500; it is just 100 times less
 * likely.
 *
 * "Without replacement" is what stops one entrant taking every place: once
 * drawn, their tickets are removed from the pool before the next place.
 *
 * @param {Array<{ userId: string, tickets: number }>} entries
 * @param {number[]} floats one per place, from the committed seed
 * @param {number} places
 */
export function drawWinners(entries, floats, places) {
  const pool = entries.filter((entry) => entry.tickets > 0).map((entry) => ({ ...entry }));
  const winners = [];

  for (let place = 0; place < places && pool.length > 0; place += 1) {
    const total = pool.reduce((sum, entry) => sum + entry.tickets, 0);
    if (total <= 0) break;

    // `floats[place]` may be undefined if the caller passed too few; treat that
    // as a hard error rather than silently drawing 0 and always picking the
    // first entrant.
    const roll = floats[place];
    if (typeof roll !== "number") throw new Error(`missing float for place ${place}`);

    let cursor = roll * total;
    let index = 0;
    for (; index < pool.length; index += 1) {
      cursor -= pool[index].tickets;
      if (cursor < 0) break;
    }
    // Floating point can leave `cursor` fractionally >= 0 on the last entry.
    if (index >= pool.length) index = pool.length - 1;

    winners.push({ ...pool[index], place: place + 1 });
    pool.splice(index, 1);
  }

  return winners;
}

/** Splits a pool across the winners actually drawn, giving the remainder to first. */
export function splitPrizes(prizePool, splits, winnerCount) {
  if (winnerCount === 0) return [];

  // With fewer entrants than places, the undrawn places' shares are
  // redistributed proportionally rather than kept by the house — the pool was
  // advertised, so the pool gets paid.
  const used = splits.slice(0, winnerCount);
  const usedTotal = used.reduce((sum, bp) => sum + bp, 0);

  const prizes = used.map((bp) => Math.floor((prizePool * bp) / usedTotal));
  const remainder = prizePool - prizes.reduce((sum, prize) => sum + prize, 0);
  prizes[0] += remainder;

  return prizes;
}
