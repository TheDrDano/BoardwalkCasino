import { asc } from "drizzle-orm";
import { requireOperator } from "@/app/admin/guard";

import { Icon } from "@/components/icons";

import { updateGame } from "@/server/admin";
import { Badge, Panel } from "@/components/ui";
import { db } from "@/db";
import { gameConfigs } from "@/db/schema";
import { GAMES_BY_KEY } from "@/lib/games";

export const metadata = { title: "Games" };
export const dynamic = "force-dynamic";

export default async function AdminGamesPage() {
  await requireOperator("admin");

  const configs = await db.select().from(gameConfigs).orderBy(asc(gameConfigs.sortOrder));

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-ink">Games</h1>

      <Panel className="space-y-2 text-xs leading-relaxed text-ink-faint">
        <p>
          <strong className="text-ink-soft">Disabling a game closes the endpoint, not just the tile.</strong>{" "}
          Every bet checks this row server-side, so a player with the page already open cannot keep
          betting on a closed game.
        </p>
        <p>
          <strong className="text-ink-soft">House edge only applies to the games that use it.</strong>{" "}
          Dice, Limbo, Mines, Hi-Lo, Wheel, Crash and Coin Flip price their payout from it. Roulette,
          Baccarat, Blackjack, Video Poker, Keno, Plinko, Sic Bo, Slots, War and Scratch carry the
          edge in their own payout tables — those are seeded at 0 here, and raising the number
          would charge the edge twice.
        </p>
      </Panel>

      <div className="space-y-2">
        {configs.map((config) => {
          const meta = GAMES_BY_KEY[config.key];

          return (
            <Panel key={config.key} className="p-3">
              <form action={updateGame} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="key" value={config.key} />

                <div className="min-w-[170px] flex-1">
                  <p className="flex items-center gap-2 text-sm font-black text-ink">
                    <Icon name={meta?.icon ?? "dice"} size={18} className="text-coral" />
                    {meta?.name ?? config.key}
                    {meta?.kind === "live" ? <Badge tone="berry">live</Badge> : null}
                  </p>
                  <p className="text-[11px] text-ink-faint">{config.key}</p>
                </div>

                <label className="flex items-center gap-2 text-xs font-bold text-ink-soft">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={config.enabled}
                    className="accent-grass"
                  />
                  Open
                </label>

                <label className="block">
                  <span className="mb-1 block text-[10px] uppercase tracking-wide text-ink-faint">
                    Min chips
                  </span>
                  <input
                    name="minChips"
                    type="number"
                    step="0.01"
                    defaultValue={config.minBet / 100}
                    className="tnum w-24 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/60"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-[10px] uppercase tracking-wide text-ink-faint">
                    Max chips
                  </span>
                  <input
                    name="maxChips"
                    type="number"
                    step="0.01"
                    defaultValue={config.maxBet / 100}
                    className="tnum w-28 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/60"
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-[10px] uppercase tracking-wide text-ink-faint">
                    Edge (bp)
                  </span>
                  <input
                    name="houseEdgeBp"
                    type="number"
                    min={0}
                    max={2000}
                    defaultValue={config.houseEdgeBp}
                    className="tnum w-24 rounded-lg border border-line bg-sand/70 px-2 py-1.5 text-xs outline-none focus:border-sea/60"
                  />
                </label>

                <button
                  type="submit"
                  className="rounded-lg border border-sea/40 bg-sea/10 px-4 py-2 text-xs font-bold text-sea hover:bg-sea/20"
                >
                  Save
                </button>
              </form>
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
