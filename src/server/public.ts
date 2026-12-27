import "server-only";

import { desc, sql } from "drizzle-orm";

import { db } from "@/db";
import { gameConfigs, users } from "@/db/schema";

/** What anyone may see: the lobby and the leaderboard. */

type Row = { id: string; username: string; avatar_hue: number; avatar_key: string | null };

const player = (row: Row) => ({
  username: row.username,
  avatarHue: row.avatar_hue,
  avatarKey: row.avatar_key,
});

/**
 * Each player's best bet of the last 24 hours, by multiplier or by profit.
 *
 * One per player. Ranking the bets themselves lets one busy player fill the whole board.
 */
async function bestBets(by: "multiplier" | "profit", limit: number) {
  const column = sql.raw(by);
  const rows = await db.execute<
    Row & { game: string; multiplier: number; profit: string; created_at: string }
  >(sql`
    select * from (
      select distinct on (b.user_id)
             b.id, b.game, b.multiplier, b.profit, b.created_at,
             u.display_name as username, u.avatar_hue, u.avatar_key
        from bets b
        join users u on u.id = b.user_id
       where b.created_at > now() - interval '24 hours' and not u.banned
       order by b.user_id, b.${column} desc
    ) best
    where best.multiplier > 1
    order by best.${column} desc
    limit ${limit}
  `);

  return rows.map((row) => ({
    id: row.id,
    ...player(row),
    game: row.game,
    multiplier: Number(row.multiplier),
    profit: Number(row.profit),
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function lobby() {
  const [configs, biggest, leaders, [house]] = await Promise.all([
    db.select({ key: gameConfigs.key, enabled: gameConfigs.enabled }).from(gameConfigs),
    bestBets("multiplier", 5),
    db.execute<Row & { profit: string; wagered: string; bets: string }>(sql`
      select u.id, u.display_name as username, u.avatar_hue, u.avatar_key,
             sum(b.profit) as profit, sum(b.stake) as wagered, count(*) as bets
        from bets b
        join users u on u.id = b.user_id
       where b.created_at > now() - interval '24 hours' and not u.banned
       group by u.id
       order by sum(b.profit) desc
       limit 8
    `),
    db.execute<{ wagered: string; paid: string; count: string; players: string }>(sql`
      select coalesce(sum(stake), 0) as wagered, coalesce(sum(payout), 0) as paid,
             count(*) as count, count(distinct user_id) as players
        from bets
       where created_at > now() - interval '24 hours'
    `),
  ]);

  return {
    closed: configs.filter((row) => !row.enabled).map((row) => row.key),
    biggest,
    leaders: leaders.map((row) => ({
      id: row.id,
      ...player(row),
      profit: Number(row.profit),
      wagered: Number(row.wagered),
      bets: Number(row.bets),
    })),
    today: {
      bets: Number(house.count),
      wagered: Number(house.wagered),
      paid: Number(house.paid),
      players: Number(house.players),
    },
  };
}

export async function leaderboard() {
  const board = (column: typeof users.balance | typeof users.totalWagered) =>
    db
      .select({
        id: users.id,
        username: users.displayName,
        avatarHue: users.avatarHue,
        avatarKey: users.avatarKey,
        balance: users.balance,
        totalWagered: users.totalWagered,
        totalWon: users.totalWon,
      })
      .from(users)
      .where(sql`not ${users.banned}`)
      .orderBy(desc(column))
      .limit(20);

  const [richest, wins, busiest] = await Promise.all([
    board(users.balance),
    bestBets("profit", 20),
    // Turnover, not profit. Kept apart from the balance board, which rewards not playing.
    board(users.totalWagered),
  ]);
  return { richest, wins, busiest };
}
