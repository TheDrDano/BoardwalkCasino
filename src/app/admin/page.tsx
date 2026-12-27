import { sql } from "drizzle-orm";
import { requireOperator } from "@/app/admin/guard";

import { Badge, Chips, Panel, Stat } from "@/components/ui";
import { db } from "@/db";
import { reconcile } from "@/server/admin";

export const metadata = { title: "Overview" };
export const dynamic = "force-dynamic";

type HouseRow = {
  players: string;
  players_24h: string;
  bets_24h: string;
  wagered_24h: string;
  paid_24h: string;
  chips_in_play: string;
  open_rounds: string;
};

export default async function AdminOverview() {
  await requireOperator();

  const [house] = await db.execute<HouseRow>(sql`
    select
      (select count(*) from users where not banned)                                       as players,
      (select count(*) from users where last_seen_at > now() - interval '24 hours')        as players_24h,
      (select count(*) from bets where created_at > now() - interval '24 hours')           as bets_24h,
      (select coalesce(sum(stake), 0) from bets where created_at > now() - interval '24 hours')  as wagered_24h,
      (select coalesce(sum(payout), 0) from bets where created_at > now() - interval '24 hours') as paid_24h,
      (select coalesce(sum(balance), 0) from users)                                        as chips_in_play,
      (select count(*) from active_rounds)                                                 as open_rounds
  `);

  const byGame = await db.execute<{
    game: string;
    bets: string;
    wagered: string;
    paid: string;
  }>(sql`
    select game, count(*) as bets,
           coalesce(sum(stake), 0) as wagered,
           coalesce(sum(payout), 0) as paid
      from bets
     where created_at > now() - interval '24 hours'
     group by game
     order by sum(stake) desc
  `);

  const drift = await reconcile();

  // Realtime lives in a separate container; if it is down the live games are
  // unavailable while the sixteen solo games keep working. Reported as its own
  // row rather than folded into a single verdict.
  let realtime: Record<string, unknown> | null = null;
  try {
    const response = await fetch(
      `${process.env.REALTIME_INTERNAL_URL ?? "http://casino-realtime:3031"}/health/detailed`,
      { cache: "no-store", signal: AbortSignal.timeout(2_000) },
    );
    realtime = response.ok ? await response.json() : null;
  } catch {
    realtime = null;
  }

  const wagered = Number(house.wagered_24h);
  const paid = Number(house.paid_24h);
  const ggr = wagered - paid;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-black text-ink">Overview</h1>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Players" value={Number(house.players).toLocaleString()} />
        <Stat label="Active 24h" value={Number(house.players_24h).toLocaleString()} />
        <Stat label="Bets 24h" value={Number(house.bets_24h).toLocaleString()} />
        <Stat label="Wagered 24h" value={<Chips credits={wagered} compact />} />
        <Stat
          label="GGR 24h"
          value={
            <span className={ggr >= 0 ? "text-grass" : "text-berry"}>
              <Chips credits={ggr} showSign compact />
            </span>
          }
        />
        <Stat label="Chips in play" value={<Chips credits={Number(house.chips_in_play)} compact />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ------------------------------------------------------ per game */}
        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-ink-faint">
            Hold by game · 24h
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-[10px] uppercase tracking-wider text-ink-faint">
                <tr className="border-b border-line/40">
                  <th className="px-4 py-2 text-left">Game</th>
                  <th className="px-3 py-2 text-right">Bets</th>
                  <th className="px-3 py-2 text-right">Wagered</th>
                  <th className="px-3 py-2 text-right">Hold</th>
                  <th className="px-4 py-2 text-right">%</th>
                </tr>
              </thead>
              <tbody>
                {byGame.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-ink-faint">
                      No bets in the last 24 hours.
                    </td>
                  </tr>
                ) : (
                  byGame.map((row) => {
                    const rowWagered = Number(row.wagered);
                    const hold = rowWagered - Number(row.paid);
                    const percent = rowWagered > 0 ? (hold / rowWagered) * 100 : 0;

                    return (
                      <tr key={row.game} className="border-b border-line/20 last:border-0">
                        <td className="px-4 py-2 font-bold text-ink-soft">{row.game}</td>
                        <td className="tnum px-3 py-2 text-right text-ink-faint">
                          {Number(row.bets).toLocaleString()}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Chips credits={rowWagered} compact className="text-ink-faint" />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Chips
                            credits={hold}
                            showSign
                            compact
                            className={hold >= 0 ? "text-grass" : "text-berry"}
                          />
                        </td>
                        {/* Over a day this bounces around a lot on the low-volume
                            games — a single big grass on a 500x tile swamps it.
                            It is a smell test, not a measurement. */}
                        <td
                          className={`tnum px-4 py-2 text-right font-bold ${
                            percent >= 0 ? "text-ink-soft" : "text-berry"
                          }`}
                        >
                          {percent.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="space-y-4">
          {/* --------------------------------------------------- realtime */}
          <Panel className="space-y-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">
                Realtime service
              </h2>
              <Badge tone={realtime ? "grass" : "berry"}>{realtime ? "up" : "unreachable"}</Badge>
            </div>

            {realtime ? (
              <dl className="grid grid-cols-2 gap-2 text-xs">
                {[
                  ["Connections", (realtime.connections as { connections: number })?.connections],
                  ["Players", (realtime.connections as { players: number })?.players],
                  ["Crash phase", (realtime.crash as { phase: string })?.phase],
                  ["Crash bets", (realtime.crash as { players: number })?.players],
                  ["Poker seated", (realtime.holdem as { seated: number })?.seated],
                  ["BJ seated", (realtime.blackjack as { seated: number })?.seated],
                  ["Uptime (s)", realtime.uptimeSeconds as number],
                  ["Memory (MB)", realtime.memoryMb as number],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-lg bg-sand/50 px-2.5 py-1.5">
                    <dt className="text-[10px] uppercase tracking-wide text-ink-faint">{String(label)}</dt>
                    <dd className="tnum font-bold text-ink">{String(value ?? "—")}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-xs leading-relaxed text-berry">
                The live games are down. The sixteen solo games are unaffected — they are served by
                this container and do not touch the realtime service.
              </p>
            )}
          </Panel>

          {/* ------------------------------------------------ reconcile */}
          <Panel className="space-y-2">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">
                Ledger reconciliation
              </h2>
              <Badge tone={drift.length === 0 ? "grass" : "berry"}>
                {drift.length === 0 ? "balanced" : `${drift.length} adrift`}
              </Badge>
            </div>

            <p className="text-[11px] leading-relaxed text-ink-faint">
              Every balance should equal the sum of that player&apos;s transactions — the two are
              written in the same database transaction, so they cannot drift. If a row appears
              here, something wrote a balance outside the wallet.
            </p>

            {drift.length > 0 ? (
              <div className="space-y-1">
                {drift.map((row) => (
                  <div
                    key={row.id}
                    className="flex items-center justify-between rounded-lg border border-berry/40 bg-berry/8 px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold text-ink-soft">{row.username}</span>
                    <span className="tnum text-berry">
                      balance {row.balance} vs ledger {row.ledger} (drift {row.drift})
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </Panel>

          <Panel>
            <h2 className="mb-2 text-sm font-black uppercase tracking-wider text-ink-faint">
              Unfinished rounds
            </h2>
            <p className="tnum text-2xl font-black text-ink">{Number(house.open_rounds)}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-ink-faint">
              Blackjack hands, mines grids and hi-lo ladders players have left open. Chips are
              committed to these; they resume when the player comes back.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
