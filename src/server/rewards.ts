import "server-only";

import { and, desc, eq, gte, sql } from "drizzle-orm";

import { db } from "@/db";
import { bets, sweepstakes, users, type User } from "@/db/schema";
import { credit, reserveNonce, activeSeedPair } from "@/server/wallet";
import { createRng } from "@/server/games/types";
import {
  CACHE_COOLDOWN_MS,
  CACHE_STREAK_GRACE_MS,
  rollCache,
  SWEEPSTAKES,
  ticketsFor,
} from "@shared/rewards.mjs";

/**
 * The Daily Cache, and reading the sweepstakes.
 *
 * The DRAW itself lives in realtime/sweepstakes.mjs — it has to run on a
 * schedule whether or not anyone has the site open, which is a job for the
 * always-on process rather than for a request handler.
 */

export type CacheResult =
  | {
      ok: true;
      tier: string;
      label: string;
      credits: number;
      multiplier: number;
      streak: number;
      balance: number;
      nextAt: string;
    }
  | { ok: false; reason: "too-soon"; nextAt: string };

/**
 * Claims the Daily Cache.
 *
 * ============================================================================
 * THE REWARD IS ROLLED FROM THE PLAYER'S OWN SEED PAIR, LIKE A BET.
 * ============================================================================
 *
 * It consumes a nonce and is reproducible from the revealed seed, so "the
 * casino decides what free stuff you get" is checkable rather than trusted. A
 * free reward drawn from `Math.random()` would be the single unverifiable
 * number in a product whose whole pitch is that nothing is.
 */
export async function claimCache(user: User): Promise<CacheResult> {
  const pair = await activeSeedPair(user.id);

  return db.transaction(async (tx) => {
    // The cooldown is enforced in the UPDATE's WHERE clause, not by comparing
    // timestamps in JavaScript first. Two tabs clicking at once would both pass
    // a read-then-write check and claim twice.
    const [claimed] = await tx
      .update(users)
      .set({
        lastCacheAt: new Date(),
        // The streak survives a gap of up to 44 hours — one missed evening does
        // not wipe two weeks of coming back. Beyond that it restarts at 1.
        cacheStreak: sql`case
          when ${users.lastCacheAt} is null then 1
          when ${users.lastCacheAt} > now() - ${`${CACHE_STREAK_GRACE_MS} milliseconds`}::interval
            then ${users.cacheStreak} + 1
          else 1
        end`,
      })
      .where(
        and(
          eq(users.id, user.id),
          sql`(${users.lastCacheAt} is null
               or ${users.lastCacheAt} <= now() - ${`${CACHE_COOLDOWN_MS} milliseconds`}::interval)`,
        ),
      )
      .returning({ streak: users.cacheStreak, lastCacheAt: users.lastCacheAt });

    if (!claimed) {
      const [row] = await tx
        .select({ lastCacheAt: users.lastCacheAt })
        .from(users)
        .where(eq(users.id, user.id));

      return {
        ok: false as const,
        reason: "too-soon" as const,
        nextAt: new Date(
          (row?.lastCacheAt?.getTime() ?? Date.now()) + CACHE_COOLDOWN_MS,
        ).toISOString(),
      };
    }

    const nonce = await reserveNonce(tx, pair.id);
    const rng = createRng(pair.serverSeed, pair.clientSeed, nonce);
    const reward = rollCache(rng.floats(1)[0], claimed.streak);

    const balance = await credit(tx, user.id, reward.credits, "bonus", {
      note: `Daily Cache: ${reward.label} (streak ${claimed.streak})`,
    });

    return {
      ok: true as const,
      tier: reward.tier,
      label: reward.label,
      credits: reward.credits,
      multiplier: reward.multiplier,
      streak: claimed.streak,
      balance,
      nextAt: new Date(Date.now() + CACHE_COOLDOWN_MS).toISOString(),
    };
  });
}

/** When this player may next open a cache, and their current streak. */
export function cacheStatus(user: User) {
  const last = user.lastCacheAt?.getTime() ?? 0;
  const nextAt = last + CACHE_COOLDOWN_MS;

  return {
    ready: Date.now() >= nextAt,
    nextAt: new Date(nextAt).toISOString(),
    streak: user.cacheStreak,
    // The streak is only still alive if the grace window has not lapsed; the
    // UI warns before it resets rather than after.
    streakExpiresAt: last ? new Date(last + CACHE_STREAK_GRACE_MS).toISOString() : null,
  };
}

/* -------------------------------------------------------------------------- */
/* Sweepstakes                                                                 */
/* -------------------------------------------------------------------------- */

export type SweepstakeView = {
  id: string;
  kind: string;
  label: string;
  closesAt: string;
  prizePool: number;
  serverSeedHash: string;
  myTickets: number;
  myWagered: number;
  entrantCount: number;
  ticketCount: number;
};

/**
 * The open draws, with this player's standing in each.
 *
 * Tickets are computed from `bets` over the window rather than stored — see the
 * comment on the `sweepstakes` table for why.
 */
export async function openSweepstakes(userId: string | null): Promise<SweepstakeView[]> {
  const open = await db
    .select()
    .from(sweepstakes)
    .where(eq(sweepstakes.state, "open"))
    .orderBy(desc(sweepstakes.closesAt));

  const views: SweepstakeView[] = [];

  for (const draw of open) {
    const [totals] = await db.execute<{ entrants: string; wagered: string }>(sql`
      select count(distinct user_id) as entrants, coalesce(sum(stake), 0) as wagered
        from bets
       where created_at >= ${draw.opensAt.toISOString()}::timestamptz and created_at < now()
    `);

    let myWagered = 0;
    if (userId) {
      const [mine] = await db
        .select({ wagered: sql<string>`coalesce(sum(${bets.stake}), 0)` })
        .from(bets)
        .where(and(eq(bets.userId, userId), gte(bets.createdAt, draw.opensAt)));
      myWagered = Number(mine?.wagered ?? 0);
    }

    views.push({
      id: draw.id,
      kind: draw.kind,
      label: SWEEPSTAKES[draw.kind as keyof typeof SWEEPSTAKES]?.label ?? draw.kind,
      closesAt: draw.closesAt.toISOString(),
      prizePool: draw.prizePool,
      // The commitment, never the seed — the draw has not happened yet.
      serverSeedHash: draw.serverSeedHash,
      myTickets: ticketsFor(myWagered),
      myWagered,
      entrantCount: Number(totals?.entrants ?? 0),
      ticketCount: ticketsFor(Number(totals?.wagered ?? 0)),
    });
  }

  return views;
}

/** The most recent settled draws, with winners and the revealed seed. */
export async function recentDraws(limit = 6) {
  const rows = await db
    .select()
    .from(sweepstakes)
    .where(eq(sweepstakes.state, "drawn"))
    .orderBy(desc(sweepstakes.drawnAt))
    .limit(limit);

  return rows.map((draw) => ({
    id: draw.id,
    kind: draw.kind,
    label: SWEEPSTAKES[draw.kind as keyof typeof SWEEPSTAKES]?.label ?? draw.kind,
    drawnAt: draw.drawnAt?.toISOString() ?? null,
    prizePool: draw.prizePool,
    winners: draw.winners as Array<{
      userId: string;
      username: string;
      tickets: number;
      place: number;
      prize: number;
    }>,
    entrantCount: draw.entrantCount,
    ticketCount: draw.ticketCount,
    // Published now that the draw is over, so the selection can be re-run.
    serverSeed: draw.serverSeed,
    serverSeedHash: draw.serverSeedHash,
    clientSeed: draw.clientSeed,
    nonce: draw.nonce,
  }));
}
