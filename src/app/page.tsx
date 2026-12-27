import Link from "next/link";

import { Icon } from "@/components/icons";
import { desc, gt, sql as raw } from "drizzle-orm";

import { GameGrid } from "@/components/game-grid";
import { Avatar, Chips, Multiplier, Panel } from "@/components/ui";
import { db } from "@/db";
import { bets, users } from "@/db/schema";
import { currentUser } from "@/server/auth";
import { CATEGORY_LABELS, GAMES, GAMES_BY_KEY, type GameCategory } from "@/lib/games";
import { cn } from "@/lib/utils";
import { gameConfigs } from "@/db/schema";

export const dynamic = "force-dynamic";

/**
 * The lobby.
 *
 * Server-rendered, so the tiles and the house numbers are present on first
 * paint. Only the parts that genuinely move — the ticker, chat, the presence
 * count — are client components fed by the socket.
 */
export default async function LobbyPage() {
  const user = await currentUser();

  const [configs, biggest, leaders, house] = await Promise.all([
    db.select({ key: gameConfigs.key, enabled: gameConfigs.enabled }).from(gameConfigs),

    /**
     * The last 24 hours' best multipliers — ONE ROW PER PLAYER.
     *
     * ========================================================================
     * `DISTINCT ON` IS THE WHOLE POINT OF THIS QUERY.
     * ========================================================================
     *
     * This started as "order the bets by multiplier and take five", which ranks
     * BETS rather than PLAYERS. On a quiet site — or any site with one
     * enthusiastic player — the top five bets are all the same person, and the
     * rail renders their name five times. That is exactly what it did.
     *
     * `distinct on (b.user_id) ... order by b.user_id, b.multiplier desc` keeps
     * each player's single best bet; the outer query then ranks those. The
     * inner ORDER BY must lead with `user_id` because that is what DISTINCT ON
     * requires, which is why this cannot be expressed as a plain
     * `orderBy(desc(multiplier))`.
     */
    db.execute<{
      id: string;
      game: string;
      multiplier: number;
      profit: string;
      username: string;
      avatar_hue: number;
      avatar_key: string | null;
    }>(raw`
      select * from (
        select distinct on (b.user_id)
               b.id, b.game, b.multiplier, b.profit,
               u.display_name as username, u.avatar_hue, u.avatar_key
          from bets b
          join users u on u.id = b.user_id
         where b.created_at > now() - interval '24 hours'
           and not u.banned
         order by b.user_id, b.multiplier desc
      ) best
      where best.multiplier > 1
      order by best.multiplier desc
      limit 5
    `),

    /**
     * The lobby leaderboard: who is up over the last 24 hours.
     *
     * Net profit rather than balance, because a balance board rewards not
     * playing — the leader would be whoever logged in, claimed their Cache and
     * closed the tab. This one moves.
     */
    db.execute<{
      id: string;
      username: string;
      avatar_hue: number;
      avatar_key: string | null;
      profit: string;
      wagered: string;
      bets: string;
    }>(raw`
      select u.id, u.display_name as username, u.avatar_hue, u.avatar_key,
             coalesce(sum(b.profit), 0) as profit,
             coalesce(sum(b.stake), 0)  as wagered,
             count(*) as bets
        from bets b
        join users u on u.id = b.user_id
       where b.created_at > now() - interval '24 hours'
         and not u.banned
       group by u.id, u.display_name, u.avatar_hue, u.avatar_key
       order by coalesce(sum(b.profit), 0) desc
       limit 8
    `),

    db.execute<{ wagered: string; paid: string; count: string; players: string }>(raw`
      select coalesce(sum(stake), 0) as wagered,
             coalesce(sum(payout), 0) as paid,
             count(*) as count,
             count(distinct user_id) as players
        from bets
       where created_at > now() - interval '24 hours'
    `),
  ]);

  const disabled = new Set(configs.filter((row) => !row.enabled).map((row) => row.key));
  const stats = house[0];

  const byCategory = new Map<GameCategory, typeof GAMES>();
  for (const game of [...GAMES].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const list = byCategory.get(game.category) ?? [];
    list.push(game);
    byCategory.set(game.category, list);
  }

  return (
    <div className="mx-auto max-w-[1600px] px-3 py-6 sm:px-5">
      {/* ------------------------------------------------------------- hero */}
      <section className="panel relative mb-8 overflow-hidden p-6 sm:p-10">
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full blur-3xl"
          style={{ background: "radial-gradient(circle, oklch(0.80 0.15 76 / 0.55), transparent 70%)" }}
        />
        <div className="relative max-w-2xl">
          <p className="mb-2 inline-flex items-center gap-2 rounded-full border-2 border-coral/30 bg-coral-wash px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-coral-deep">
            <Icon name="ticket" size={14} />
            Free tokens · no deposits · no cash out
          </p>
          <h1 className="sign-text text-4xl font-black leading-[1.05] tracking-tight text-ink sm:text-6xl">
            Twenty games
            <br />
            <span className="text-coral">on the pier.</span>
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-ink-soft">
            Twenty games and four live tables, played entirely with free tokens. Nothing here
            costs money, nothing here pays out money, and the whole thing exists because the
            mechanics are more interesting than the stakes.
          </p>

          <div className="mt-6 flex flex-wrap gap-3">
            {user ? (
              <>
                <Link
                  href="/live/crash"
                  className="inline-flex items-center gap-2 rounded-xl bg-coral px-5 py-3 text-sm font-black text-white border-b-4 border-coral-deep transition-all hover:bg-coral-deep active:translate-y-[2px] active:border-b-2"
                >
                  <Icon name="rocket" size={20} /> Play Crash
                </Link>
                <Link
                  href="/live/holdem"
                  className="inline-flex items-center gap-2 rounded-xl border-2 border-line bg-paper px-5 py-3 text-sm font-bold text-ink transition-colors hover:border-line-strong"
                >
                  <Icon name="club" size={20} /> Poker tables
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-xl bg-coral px-5 py-3 text-sm font-black text-white border-b-4 border-coral-deep transition-all hover:bg-coral-deep active:translate-y-[2px] active:border-b-2"
                >
                  Grab 5,000 free tokens
                </Link>
                <Link
                  href="/about"
                  className="inline-flex items-center gap-2 rounded-xl border-2 border-line bg-paper px-5 py-3 text-sm font-bold text-ink transition-colors hover:border-line-strong"
                >
                  What this is
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------ stats */}
      <section className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Bets · 24h</p>
          <p className="tnum text-2xl font-black text-ink">
            {Number(stats?.count ?? 0).toLocaleString()}
          </p>
        </Panel>
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Wagered · 24h</p>
          <p className="text-2xl font-black text-sunshine">
            <Chips credits={Number(stats?.wagered ?? 0)} compact />
          </p>
        </Panel>
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Paid out · 24h</p>
          <p className="text-2xl font-black text-grass">
            <Chips credits={Number(stats?.paid ?? 0)} compact />
          </p>
        </Panel>
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">
            Players · 24h
          </p>
          <p className="tnum text-2xl font-black text-ink">
            {Number(stats?.players ?? 0).toLocaleString()}
          </p>
        </Panel>
      </section>

      {/* --------------------------------------------------------- big wins */}
      {/* One entry per PLAYER, not per bet — see the DISTINCT ON query above. */}
      {biggest.length > 0 ? (
        <section className="mb-8">
          <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-ink-faint">
            Biggest multipliers · last 24 hours
          </h2>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {biggest.map((bet) => (
              <div
                key={bet.id}
                className="flex items-center justify-between gap-2 rounded-xl border-2 border-sunshine/30 bg-sunshine-wash px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar name={bet.username} hue={bet.avatar_hue} avatarKey={bet.avatar_key} size={26} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink-soft">{bet.username}</p>
                    <p className="truncate text-[10px] text-ink-faint">
                      {GAMES_BY_KEY[bet.game]?.name ?? bet.game}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <Multiplier value={Number(bet.multiplier)} className="block text-sm" />
                  <Chips
                    credits={Number(bet.profit)}
                    showSign
                    compact
                    className="text-[10px] text-grass"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* ------------------------------------------------------ leaderboard */}
      {leaders.length > 0 ? (
        <section className="mb-8">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">
              Leaderboard · last 24 hours
            </h2>
            <Link href="/leaderboard" className="text-xs font-bold text-sea hover:underline">
              All-time boards
            </Link>
          </div>

          <Panel className="p-0">
            {leaders.map((player, index) => {
              const profit = Number(player.profit);

              return (
                <div
                  key={player.id}
                  className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5 last:border-0"
                >
                  {/* The top three get the medal colours; the rest get a plain
                      number, so the podium reads at a glance without a legend. */}
                  <span
                    className={cn(
                      "tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black",
                      index === 0
                        ? "bg-sunshine text-ink"
                        : index === 1
                          ? "bg-line-strong text-ink"
                          : index === 2
                            ? "bg-coral/70 text-white"
                            : "text-ink-faint",
                    )}
                  >
                    {index + 1}
                  </span>

                  <Avatar name={player.username} hue={player.avatar_hue} avatarKey={player.avatar_key} size={28} />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink">{player.username}</p>
                    <p className="text-[10px] text-ink-faint">
                      {Number(player.bets).toLocaleString()} bets ·{" "}
                      <Chips credits={Number(player.wagered)} compact /> wagered
                    </p>
                  </div>

                  <Chips
                    credits={profit}
                    showSign
                    compact
                    className={cn("text-sm", profit >= 0 ? "text-grass" : "text-berry")}
                  />
                </div>
              );
            })}
          </Panel>
        </section>
      ) : null}

      {/* ------------------------------------------------------------ games */}
      {(["live", "originals", "table", "slots", "instant"] as GameCategory[]).map((category) => {
        const list = byCategory.get(category);
        if (!list?.length) return null;

        return (
          <section key={category} className="mb-8">
            <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-ink-faint">
              {CATEGORY_LABELS[category]}
            </h2>
            <GameGrid games={list} disabled={[...disabled]} />
          </section>
        );
      })}
    </div>
  );
}
