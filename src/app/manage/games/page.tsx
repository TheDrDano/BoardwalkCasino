import { asc } from "drizzle-orm";

import { requireOperator } from "@/app/manage/guard";
import { ActionForm, Field, Submit } from "@/components/admin/form";
import { PageTitle } from "@/components/admin/parts";
import { inputClass } from "@/components/admin/styles";
import { Icon } from "@/components/icons";
import { Panel } from "@/components/ui";
import { db } from "@/db";
import { gameConfigs } from "@/db/schema";
import { GAMES } from "@/lib/games";
import { cn } from "@/lib/utils";
import { setGameOpen, updateGame } from "@/server/admin/house";

export const metadata = { title: "Games" };
export const dynamic = "force-dynamic";

/** The only games that work their prices out from this number. */
const EDGE_GAMES = new Set(["dice", "limbo", "mines", "hilo", "coinflip", "ride-the-bus"]);
/** Every table here has its own blinds and limits. */
const TABLE_GAMES = new Set(["holdem", "live-blackjack"]);

export default async function GamesPage() {
  await requireOperator("admin");

  const configs = new Map(
    (await db.select().from(gameConfigs).orderBy(asc(gameConfigs.sortOrder))).map((row) => [row.key, row]),
  );

  return (
    <div>
      <PageTitle title="Games">
        <p className="max-w-xl text-sm text-ink-soft">
          A closed game takes no new bets, not even from players who have it open. Rounds that are
          already going can be finished.
        </p>
      </PageTitle>

      <Panel className="divide-y divide-line/60 overflow-hidden p-0">
        {GAMES.map((game) => {
          const config = configs.get(game.key);
          if (!config) return null;

          return (
            <div
              key={game.key}
              className={cn(
                "grid items-center gap-x-6 gap-y-3 px-4 py-3 md:grid-cols-[14rem_9rem_1fr]",
                !config.enabled && "bg-mist",
              )}
            >
              <p className="flex items-center gap-2.5 font-bold text-ink">
                <Icon name={game.icon} size={20} className={config.enabled ? "text-coral" : "text-ink-faint"} />
                {game.name}
                {game.kind === "live" ? <span className="text-xs font-bold text-sea-deep">live</span> : null}
              </p>

              <ActionForm action={setGameOpen} fields={{ key: game.key, open: String(!config.enabled) }}>
                <Submit tone={config.enabled ? "good" : "bad"} confirm={config.enabled ? "Close it?" : undefined}>
                  {config.enabled ? "Open" : "Closed"}
                </Submit>
              </ActionForm>

              {TABLE_GAMES.has(game.key) ? (
                <p className="text-sm text-ink-soft">Each table has its own limits.</p>
              ) : (
                <ActionForm action={updateGame} fields={{ key: game.key }}>
                  <Field label="Lowest bet" className="w-28">
                    <input
                      name="minBet"
                      type="number"
                      min={1}
                      step={1}
                      required
                      defaultValue={config.minBet}
                      className={cn(inputClass, "tnum w-full")}
                    />
                  </Field>
                  <Field label="Highest bet" className="w-32">
                    <input
                      name="maxBet"
                      type="number"
                      min={1}
                      step={1}
                      required
                      defaultValue={config.maxBet}
                      className={cn(inputClass, "tnum w-full")}
                    />
                  </Field>
                  {EDGE_GAMES.has(game.key) ? (
                    <Field label="House edge, %" className="w-28">
                      <input
                        name="edge"
                        type="number"
                        min={0}
                        max={20}
                        step={0.01}
                        required
                        defaultValue={config.houseEdgeBp / 100}
                        className={cn(inputClass, "tnum w-full")}
                      />
                    </Field>
                  ) : (
                    <p className="flex h-9 w-28 items-center text-xs text-ink-faint">
                      Edge is in the payouts
                    </p>
                  )}
                  <Submit>Save</Submit>
                </ActionForm>
              )}
            </div>
          );
        })}
      </Panel>
    </div>
  );
}
