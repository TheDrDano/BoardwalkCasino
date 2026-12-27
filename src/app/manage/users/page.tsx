import Link from "next/link";

import { requireOperator } from "@/app/manage/guard";
import { Empty, PageTitle, PlayerLink, Profit, Tabs, td, th } from "@/components/admin/parts";
import { PlayerBadges } from "@/components/admin/player-badges";
import { inputClass } from "@/components/admin/styles";
import { Chips, Panel } from "@/components/ui";
import { cn, timeAgo } from "@/lib/utils";
import { findPlayers, PLAYER_SORTS, PLAYER_VIEWS } from "@/server/admin/queries";
import { levelFor } from "@shared/levels.mjs";

export const metadata = { title: "Players" };
export const dynamic = "force-dynamic";

type Params = { q?: string; view?: string; sort?: string; page?: string };

export default async function PlayersPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOperator();

  const params = await searchParams;
  const query = (params.q ?? "").trim().slice(0, 100);
  const view = (params.view && params.view in PLAYER_VIEWS ? params.view : "all") as keyof typeof PLAYER_VIEWS;
  const sort = (params.sort && params.sort in PLAYER_SORTS ? params.sort : "seen") as keyof typeof PLAYER_SORTS;
  const page = Math.max(0, Math.min(10_000, Math.floor(Number(params.page) || 0)));

  const { players, more } = await findPlayers({ query, view, sort, page });

  const href = (change: Partial<Record<keyof Params, string>>) => {
    const next = { q: query, view, sort, ...change };
    return `/manage/users?${new URLSearchParams(Object.entries(next).filter(([, value]) => value))}`;
  };

  return (
    <div>
      <PageTitle title="Players">
        <form className="flex w-full gap-2 sm:w-auto">
          <input type="hidden" name="view" value={view} />
          <input type="hidden" name="sort" value={sort} />
          <input
            key={query}
            type="search"
            name="q"
            defaultValue={query}
            aria-label="Search players"
            placeholder="Name or email"
            className={cn(inputClass, "flex-1 sm:w-64")}
          />
          <button
            type="submit"
            className="h-9 rounded-lg border-2 border-line bg-paper px-3.5 text-sm font-bold text-ink hover:border-line-strong"
          >
            Search
          </button>
        </form>
      </PageTitle>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Tabs tabs={PLAYER_VIEWS} current={view} href={(key) => href({ view: key })} />
        <p className="flex flex-wrap gap-x-3 text-sm text-ink-soft">
          Sort by
          {Object.entries(PLAYER_SORTS).map(([key, label]) => (
            <Link
              key={key}
              href={href({ sort: key })}
              aria-current={key === sort ? "true" : undefined}
              className={cn("font-bold hover:underline", key === sort ? "text-ink underline" : "text-sea-deep")}
            >
              {label}
            </Link>
          ))}
        </p>
      </div>

      <Panel className="overflow-hidden p-0">
        {players.length === 0 ? (
          <Empty>{query ? `Nobody matches “${query}”.` : "Nobody here."}</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-right">
                  <th className={cn(th, "text-left")}>Player</th>
                  <th className={cn(th, "text-left")}>Status</th>
                  <th className={th}>Level</th>
                  <th className={th}>Balance</th>
                  <th className={th}>Wagered</th>
                  <th className={th}>Won or lost</th>
                  <th className={th}>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {players.map((player) => (
                  <tr key={player.id} className="border-b border-line/60 text-right last:border-0 hover:bg-mist/60">
                    <td className={cn(td, "text-left")}>
                      <PlayerLink {...player} username={player.displayName} />
                      {player.email ? <p className="pl-[30px] text-xs text-ink-faint">{player.email}</p> : null}
                    </td>
                    <td className={cn(td, "text-left")}>
                      <PlayerBadges player={player} />
                    </td>
                    <td className={cn(td, "tnum text-ink-soft")}>
                      {levelFor(player.totalWagered, player.levelOverride).level}
                    </td>
                    <td className={td}>
                      <Chips credits={player.balance} className="text-ink" />
                    </td>
                    <td className={td}>
                      <Chips credits={player.totalWagered} compact className="text-ink-soft" />
                    </td>
                    <td className={td}>
                      <Profit credits={player.totalWon - player.totalWagered} />
                    </td>
                    <td className={cn(td, "whitespace-nowrap text-ink-faint")}>{timeAgo(player.lastSeenAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {page > 0 || more ? (
        <div className="mt-3 flex justify-between text-sm font-bold text-sea-deep">
          {page > 0 ? <Link href={href({ page: String(page - 1) })}>Previous</Link> : <span />}
          {more ? <Link href={href({ page: String(page + 1) })}>Next</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
