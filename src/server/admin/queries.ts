import "server-only";

import { and, desc, eq, gt, ilike, ne, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { db } from "@/db";
import { auditLog, bets, chatMessages, chatRooms, transactions, users } from "@/db/schema";

/** What the panel reads. Every page checks the role before it calls these. */

/* --------------------------------------------------------------- overview */

export async function houseToday() {
  const [totals, byGame] = await Promise.all([
    db.execute<Record<"players" | "active" | "fresh" | "bets" | "wagered" | "paid" | "held" | "rounds", string>>(sql`
      select
        (select count(*) from users where not banned) as players,
        (select count(*) from users where last_seen_at > now() - interval '24 hours') as active,
        (select count(*) from users where created_at > now() - interval '24 hours') as fresh,
        (select coalesce(sum(balance), 0) from users) as held,
        (select count(*) from active_rounds) as rounds,
        count(*) as bets, coalesce(sum(stake), 0) as wagered, coalesce(sum(payout), 0) as paid
        from bets where created_at > now() - interval '24 hours'
    `),
    db.execute<Record<"game" | "bets" | "wagered" | "paid", string>>(sql`
      select game, count(*) as bets, coalesce(sum(stake), 0) as wagered, coalesce(sum(payout), 0) as paid
        from bets
       where created_at > now() - interval '24 hours'
       group by game
       order by sum(stake) desc
    `),
  ]);

  const [row] = totals;
  return {
    players: Number(row.players),
    active: Number(row.active),
    fresh: Number(row.fresh),
    held: Number(row.held),
    rounds: Number(row.rounds),
    bets: Number(row.bets),
    wagered: Number(row.wagered),
    result: Number(row.wagered) - Number(row.paid),
    byGame: byGame.map((game) => ({
      key: game.game,
      bets: Number(game.bets),
      wagered: Number(game.wagered),
      result: Number(game.wagered) - Number(game.paid),
    })),
  };
}

/**
 * Accounts whose balance isn't the sum of their transactions.
 *
 * Both are written in one database transaction, so this should always be empty. A row here means
 * something changed a balance without going through the wallet.
 */
export async function wrongBalances() {
  const rows = await db.execute<{ id: string; username: string; balance: string; ledger: string }>(sql`
    select u.id, u.display_name as username, u.balance, coalesce(t.total, 0) as ledger
      from users u
      left join (select user_id, sum(amount) as total from transactions group by user_id) t
        on t.user_id = u.id
     where u.balance <> coalesce(t.total, 0)
     limit 50
  `);
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    balance: Number(row.balance),
    ledger: Number(row.ledger),
  }));
}

export type LiveStatus = {
  uptimeSeconds: number;
  connections: { connections: number; players: number };
  crash: { phase: string; players: number };
  holdem: { seated: number };
  blackjack: { seated: number };
};

/** Null when the live games are down. */
export async function liveStatus(): Promise<LiveStatus | null> {
  const url = process.env.REALTIME_INTERNAL_URL ?? "http://casino-realtime:3031";
  try {
    const response = await fetch(`${url}/health/detailed`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/* ---------------------------------------------------------------- players */

export const PLAYER_VIEWS = { all: "All", staff: "Staff", limited: "Muted or limited", banned: "Banned" };
export const PLAYER_SORTS = {
  seen: "Last seen",
  new: "Newest",
  balance: "Balance",
  wagered: "Most wagered",
};
const PAGE = 40;

export async function findPlayers({
  query,
  view,
  sort,
  page,
}: {
  query: string;
  view: keyof typeof PLAYER_VIEWS;
  sort: keyof typeof PLAYER_SORTS;
  page: number;
}) {
  const like = `%${query.replace(/[\\%_]/g, "\\$&")}%`;
  const where: Record<keyof typeof PLAYER_VIEWS, SQL | undefined> = {
    all: undefined,
    staff: ne(users.role, "player"),
    limited: or(gt(users.mutedUntil, sql`now()`), users.tableBanned, users.browserBanned),
    banned: eq(users.banned, true),
  };
  const order = {
    seen: desc(users.lastSeenAt),
    new: desc(users.createdAt),
    balance: desc(users.balance),
    wagered: desc(users.totalWagered),
  };

  const rows = await db
    .select()
    .from(users)
    .where(
      and(
        where[view],
        query
          ? or(ilike(users.username, like), ilike(users.displayName, like), ilike(users.email, like))
          : undefined,
      ),
    )
    .orderBy(order[sort], users.id)
    .limit(PAGE + 1)
    .offset(page * PAGE);

  return { players: rows.slice(0, PAGE), more: rows.length > PAGE };
}

export async function playerDetail(id: string) {
  const [player] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!player) return null;

  const actor = alias(users, "actor");
  const [recentBets, tokens, log] = await Promise.all([
    findBets({ userId: id, limit: 25 }),
    db
      .select({
        id: transactions.id,
        kind: transactions.kind,
        amount: transactions.amount,
        balanceAfter: transactions.balanceAfter,
        note: transactions.note,
        createdAt: transactions.createdAt,
        actor: actor.displayName,
      })
      .from(transactions)
      .leftJoin(actor, eq(actor.id, transactions.actorId))
      .where(and(eq(transactions.userId, id), sql`${transactions.kind} not in ('bet', 'payout')`))
      .orderBy(desc(transactions.createdAt))
      .limit(25),
    auditTrail({ targetId: id, limit: 25 }),
  ]);
  return { player, bets: recentBets, tokens, log };
}

/* ------------------------------------------------------------ bets, logs */

export async function findBets({
  userId,
  player,
  game,
  wins,
  limit,
}: {
  userId?: string;
  player?: string;
  game?: string;
  wins?: boolean;
  limit: number;
}) {
  return db
    .select({
      id: bets.id,
      userId: bets.userId,
      game: bets.game,
      stake: bets.stake,
      multiplier: bets.multiplier,
      profit: bets.profit,
      createdAt: bets.createdAt,
      username: users.displayName,
      avatarHue: users.avatarHue,
      avatarKey: users.avatarKey,
    })
    .from(bets)
    .innerJoin(users, eq(users.id, bets.userId))
    .where(
      and(
        userId ? eq(bets.userId, userId) : undefined,
        player ? eq(users.username, player.toLowerCase()) : undefined,
        game ? eq(bets.game, game) : undefined,
        wins ? gt(bets.profit, 0) : undefined,
      ),
    )
    .orderBy(desc(bets.createdAt))
    .limit(limit);
}

export type AuditEntry = Awaited<ReturnType<typeof auditTrail>>[number];

export async function auditTrail({ targetId, limit }: { targetId?: string; limit: number }) {
  const about = alias(users, "about");
  return db
    .select({
      id: auditLog.id,
      action: auditLog.action,
      targetType: auditLog.targetType,
      targetId: auditLog.targetId,
      meta: auditLog.meta,
      createdAt: auditLog.createdAt,
      actor: users.displayName,
      about: about.displayName,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .leftJoin(about, sql`${about.id}::text = ${auditLog.targetId}`)
    .where(targetId ? eq(auditLog.targetId, targetId) : undefined)
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
}

/** Rooms with a password and invite-only rooms are left out: those talks aren't the house's. */
export async function recentChat(limit: number) {
  return db
    .select({
      id: chatMessages.id,
      userId: chatMessages.userId,
      body: chatMessages.body,
      room: chatMessages.room,
      roomName: chatRooms.name,
      deleted: chatMessages.deleted,
      createdAt: chatMessages.createdAt,
      username: users.displayName,
      role: users.role,
      avatarHue: users.avatarHue,
      avatarKey: users.avatarKey,
      mutedUntil: users.mutedUntil,
    })
    .from(chatMessages)
    .innerJoin(users, eq(users.id, chatMessages.userId))
    .leftJoin(chatRooms, eq(chatRooms.slug, chatMessages.room))
    .where(or(sql`${chatRooms.id} is null`, eq(chatRooms.visibility, "open")))
    .orderBy(desc(chatMessages.createdAt))
    .limit(limit);
}
