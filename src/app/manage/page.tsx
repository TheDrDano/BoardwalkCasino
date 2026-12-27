import Link from "next/link";

import { requireOperator } from "@/app/manage/guard";
import { AutoRefresh } from "@/components/admin/auto-refresh";
import { Empty, LogList, PageTitle, Profit, Section, td, th } from "@/components/admin/parts";
import { Chips, Stat } from "@/components/ui";
import { db } from "@/db";
import { gameConfigs } from "@/db/schema";
import { GAMES_BY_KEY } from "@/lib/games";
import { cn } from "@/lib/utils";
import { auditTrail, houseToday, liveStatus, wrongBalances } from "@/server/admin/queries";
import { mailConfigured } from "@/server/mail";
import { BROWSERS_PAUSED, flagState } from "@/server/settings";

export const dynamic = "force-dynamic";

type Problem = { text: string; href?: string; serious?: boolean };

export default async function OverviewPage() {
  await requireOperator();

  const [today, live, wrong, configs, browsers, log] = await Promise.all([
    houseToday(),
    liveStatus(),
    wrongBalances(),
    db.select().from(gameConfigs),
    flagState(BROWSERS_PAUSED),
    auditTrail({ limit: 8 }),
  ]);

  const closed = configs.filter((game) => !game.enabled).map((game) => GAMES_BY_KEY[game.key]?.name ?? game.key);

  const problems: Problem[] = [];
  if (!live) {
    problems.push({
      serious: true,
      text: "The live games are down: crash, live roulette, Hold'em, live blackjack and chat. The solo games still work.",
    });
  }
  for (const row of wrong) {
    problems.push({
      serious: true,
      href: `/manage/users/${row.id}`,
      text: `${row.username} has ${row.balance.toLocaleString()} tokens, but their history adds up to ${row.ledger.toLocaleString()}.`,
    });
  }
  if (!mailConfigured()) {
    problems.push({
      serious: true,
      text: "Email isn't set up, so new players can't get their sign-up code. Set RESEND_API_KEY and MAIL_FROM.",
    });
  }
  if (closed.length > 0) problems.push({ text: `Closed: ${closed.join(", ")}.`, href: "/manage/games" });
  if (browsers.on) problems.push({ text: "The browsers are switched off.", href: "/manage/browser" });

  return (
    <div>
      <AutoRefresh seconds={20} />
      <PageTitle title="Overview">
        <p className="text-sm text-ink-soft">The last 24 hours. Updates by itself.</p>
      </PageTitle>

      {problems.length === 0 ? (
        <p className="mb-5 rounded-xl border-2 border-grass/40 bg-grass-wash px-4 py-3 text-sm font-bold text-grass-deep">
          Everything is running, and every balance adds up.
        </p>
      ) : (
        <ul className="mb-5 space-y-2">
          {problems.map((problem) => (
            <li
              key={problem.text}
              className={cn(
                "rounded-xl border-2 px-4 py-3 text-sm font-bold text-ink",
                problem.serious ? "border-berry/50 bg-berry-wash" : "border-sunshine/60 bg-sunshine-wash",
              )}
            >
              {problem.href ? (
                <Link href={problem.href} className="hover:underline">
                  {problem.text}
                </Link>
              ) : (
                problem.text
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Online now" value={live ? live.connections.players.toLocaleString() : "–"} />
        <Stat label="Played today" value={`${today.active} of ${today.players}`} />
        <Stat label="New players" value={today.fresh.toLocaleString()} />
        <Stat label="Bets" value={today.bets.toLocaleString()} />
        <Stat label="Wagered" value={<Chips credits={today.wagered} compact />} />
        <Stat label="House result" value={<Profit credits={today.result} />} />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <Section title="Games" note="What was bet, and what the house kept of it" flush>
          {today.byGame.length === 0 ? (
            <Empty>No bets in the last 24 hours.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-right">
                    <th className={cn(th, "text-left")}>Game</th>
                    <th className={th}>Bets</th>
                    <th className={th}>Wagered</th>
                    <th className={th}>House result</th>
                    <th className={th}>Kept</th>
                  </tr>
                </thead>
                <tbody>
                  {today.byGame.map((game) => (
                    <tr key={game.key} className="border-b border-line/60 text-right last:border-0">
                      <td className={cn(td, "whitespace-nowrap text-left font-bold")}>
                        <Link href={`/manage/bets?game=${game.key}`} className="text-ink hover:underline">
                          {GAMES_BY_KEY[game.key]?.name ?? game.key}
                        </Link>
                      </td>
                      <td className={cn(td, "tnum text-ink-soft")}>{game.bets.toLocaleString()}</td>
                      <td className={td}>
                        <Chips credits={game.wagered} className="text-ink-soft" />
                      </td>
                      <td className={td}>
                        <Profit credits={game.result} />
                      </td>
                      <td className={cn(td, "tnum text-ink-soft")}>
                        {game.wagered > 0 ? `${((game.result / game.wagered) * 100).toFixed(1)}%` : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <div className="space-y-5">
          <Section title="Right now">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {(
                [
                  ["In this crash round", live?.crash.players],
                  ["At poker tables", live?.holdem.seated],
                  ["At blackjack tables", live?.blackjack.seated],
                  ["Solo rounds left open", today.rounds],
                  ["Tokens players hold", <Chips key="held" credits={today.held} compact />],
                  ["Live games up for", live ? duration(live.uptimeSeconds) : undefined],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-ink-soft">{label}</dt>
                  <dd className="tnum font-black text-ink">{value ?? "–"}</dd>
                </div>
              ))}
            </dl>
          </Section>

          <Section
            title="Latest staff actions"
            flush
            aside={
              <Link href="/manage/audit" className="text-xs font-bold text-sea-deep hover:underline">
                See all
              </Link>
            }
          >
            <LogList entries={log} />
          </Section>
        </div>
      </div>
    </div>
  );
}

function duration(seconds: number) {
  if (seconds < 3_600) return `${Math.max(1, Math.round(seconds / 60))} min`;
  if (seconds < 172_800) return `${Math.round(seconds / 3_600)} hours`;
  return `${Math.round(seconds / 86_400)} days`;
}
