import type { Metadata } from "next";
import { desc, gt, sql } from "drizzle-orm";

import { Avatar, Chips, Multiplier, Panel } from "@/components/ui";
import { db } from "@/db";
import { bets, users } from "@/db/schema";
import { GAMES_BY_KEY } from "@/lib/games";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Leaderboard" };
export const dynamic = "force-dynamic";

export default async function LeaderboardPage() {
  const since = new Date(Date.now() - 86_400_000);

  const [richest, biggestWins, mostWagered] = await Promise.all([
    db
      .select({
        id: users.id,
        username: users.displayName,
        avatarHue: users.avatarHue,
        avatarKey: users.avatarKey,
        balance: users.balance,
        betCount: users.betCount,
      })
      .from(users)
      .where(sql`not ${users.banned}`)
      .orderBy(desc(users.balance))
      .limit(20),

    /**
     * ONE ROW PER PLAYER, not per bet.
     *
     * Ranking raw bets means a single busy player fills the whole board with
     * their own name — which is exactly what the lobby rail did before the same
     * fix. `distinct on (b.user_id)` keeps each player's best result and the
     * outer query ranks those.
     */
    db.execute<{
      id: string;
      game: string;
      multiplier: number;
      stake: string;
      profit: string;
      created_at: string;
      username: string;
      avatar_hue: number;
      avatar_key: string | null;
    }>(sql`
      select * from (
        select distinct on (b.user_id)
               b.id, b.game, b.multiplier, b.stake, b.profit, b.created_at,
               u.display_name as username, u.avatar_hue, u.avatar_key
          from bets b
          join users u on u.id = b.user_id
         where b.created_at > ${since.toISOString()}::timestamptz and not u.banned
         order by b.user_id, b.profit desc
      ) best
      where best.profit > 0
      order by best.profit desc
      limit 20
    `),

    // Turnover, not profit — the "most active" board. Deliberately separate
    // from the balance board, which rewards not playing.
    db
      .select({
        id: users.id,
        username: users.displayName,
        avatarHue: users.avatarHue,
        avatarKey: users.avatarKey,
        totalWagered: users.totalWagered,
        totalWon: users.totalWon,
      })
      .from(users)
      .where(sql`not ${users.banned}`)
      .orderBy(desc(users.totalWagered))
      .limit(20),
  ]);

  return (
    <div className="mx-auto max-w-6xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Leaderboard</h1>
      <p className="mb-6 text-sm text-ink-soft">
        Play chips, so none of this is worth anything — which is the only reason it can be a public
        list of who is up.
      </p>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-sunshine">
            Deepest pockets
          </h2>
          <div>
            {richest.map((player, index) => (
              <div
                key={player.id}
                className="flex items-center gap-2.5 border-b border-line/30 px-4 py-2.5 last:border-0"
              >
                <span className="tnum w-5 text-xs font-black text-ink-faint">{index + 1}</span>
                <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={26} />
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink-soft">
                  {player.username}
                </span>
                <Chips credits={player.balance} compact className="text-xs text-sunshine" />
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-grass">
            Biggest wins · 24h
          </h2>
          <div>
            {biggestWins.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-faint">Nothing yet today.</p>
            ) : (
              biggestWins.map((bet) => (
                <div
                  key={bet.id}
                  className="flex items-center gap-2.5 border-b border-line/30 px-4 py-2.5 last:border-0"
                >
                  <Avatar name={bet.username} hue={bet.avatar_hue} avatarKey={bet.avatar_key} size={26} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-ink-soft">{bet.username}</p>
                    <p className="truncate text-[10px] text-ink-faint">
                      {GAMES_BY_KEY[bet.game]?.name ?? bet.game} · {timeAgo(bet.created_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    <Multiplier value={Number(bet.multiplier)} className="block text-xs" />
                    <Chips credits={Number(bet.profit)} showSign compact className="text-[10px] text-grass" />
                  </div>
                </div>
              ))
            )}
          </div>
        </Panel>

        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-sea">
            Most wagered · all time
          </h2>
          <div>
            {mostWagered.map((player, index) => (
              <div
                key={player.id}
                className="flex items-center gap-2.5 border-b border-line/30 px-4 py-2.5 last:border-0"
              >
                <span className="tnum w-5 text-xs font-black text-ink-faint">{index + 1}</span>
                <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={26} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-ink-soft">{player.username}</p>
                  <p className="text-[10px] text-ink-faint">
                    net{" "}
                    <span
                      className={
                        player.totalWon - player.totalWagered >= 0 ? "text-grass" : "text-berry"
                      }
                    >
                      {((player.totalWon - player.totalWagered) / 100).toFixed(0)}
                    </span>
                  </p>
                </div>
                <Chips credits={player.totalWagered} compact className="text-xs text-sea" />
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
