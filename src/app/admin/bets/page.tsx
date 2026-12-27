import { desc, sql } from "drizzle-orm";
import { requireOperator } from "@/app/admin/guard";

import { Avatar, Chips, Multiplier, Panel } from "@/components/ui";
import { db } from "@/db";
import { bets, users } from "@/db/schema";
import { timeAgo } from "@/lib/utils";

export const metadata = { title: "Bets" };
export const dynamic = "force-dynamic";

export default async function AdminBetsPage() {
  await requireOperator();

  const rows = await db
    .select({
      id: bets.id,
      game: bets.game,
      stake: bets.stake,
      multiplier: bets.multiplier,
      payout: bets.payout,
      profit: bets.profit,
      nonce: bets.nonce,
      createdAt: bets.createdAt,
      username: users.displayName,
      avatarHue: users.avatarHue,
      avatarKey: users.avatarKey,
    })
    .from(bets)
    .innerJoin(users, sql`${users.id} = ${bets.userId}`)
    .orderBy(desc(bets.createdAt))
    .limit(120);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-ink">Recent bets</h1>

      <Panel className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-ink-faint">
              <tr className="border-b border-line/40">
                <th className="px-4 py-2 text-left">Player</th>
                <th className="px-3 py-2 text-left">Game</th>
                <th className="px-3 py-2 text-right">Stake</th>
                <th className="px-3 py-2 text-right">Multi</th>
                <th className="px-3 py-2 text-right">Payout</th>
                <th className="px-3 py-2 text-right">P/L</th>
                <th className="px-4 py-2 text-right">When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((bet) => (
                <tr key={bet.id} className="border-b border-line/20 last:border-0">
                  <td className="px-4 py-2">
                    <span className="flex items-center gap-2">
                      <Avatar name={bet.username} hue={bet.avatarHue} avatarKey={bet.avatarKey} size={20} />
                      <span className="font-bold text-ink-soft">{bet.username}</span>
                    </span>
                  </td>
                  <td className="px-3 py-2 text-ink-faint">{bet.game}</td>
                  <td className="px-3 py-2 text-right">
                    <Chips credits={bet.stake} compact className="text-ink-soft" />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Multiplier value={bet.multiplier} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Chips credits={bet.payout} compact className="text-ink-faint" />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Chips
                      credits={bet.profit}
                      showSign
                      compact
                      className={bet.profit > 0 ? "text-grass" : "text-berry"}
                    />
                  </td>
                  <td className="px-4 py-2 text-right text-ink-faint">{timeAgo(bet.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
