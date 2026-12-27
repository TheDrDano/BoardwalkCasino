import { requireOperator } from "@/app/manage/guard";
import { BetTable, PageTitle } from "@/components/admin/parts";
import { inputClass } from "@/components/admin/styles";
import { Panel } from "@/components/ui";
import { GAMES, GAMES_BY_KEY } from "@/lib/games";
import { cn } from "@/lib/utils";
import { findBets } from "@/server/admin/queries";

export const metadata = { title: "Bets" };
export const dynamic = "force-dynamic";

export default async function BetsPage({
  searchParams,
}: {
  searchParams: Promise<{ player?: string; game?: string; wins?: string }>;
}) {
  await requireOperator();

  const params = await searchParams;
  const player = params.player?.trim() ?? "";
  const game = params.game && params.game in GAMES_BY_KEY ? params.game : "";
  const wins = params.wins === "1";
  const bets = await findBets({ player, game, wins, limit: 150 });

  return (
    <div>
      <PageTitle title="Bets">
        <form key={`${player}/${game}/${wins}`} className="flex flex-wrap items-center gap-2">
          <input
            name="player"
            defaultValue={player}
            aria-label="Player"
            placeholder="Username"
            className={cn(inputClass, "w-40")}
          />
          <select name="game" defaultValue={game} aria-label="Game" className={inputClass}>
            <option value="">All games</option>
            {GAMES.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.name}
              </option>
            ))}
          </select>
          <label className="flex h-9 items-center gap-2 text-sm text-ink">
            <input type="checkbox" name="wins" value="1" defaultChecked={wins} className="size-4 accent-sea-deep" />
            Only wins
          </label>
          <button
            type="submit"
            className="h-9 rounded-lg border-2 border-line bg-paper px-3.5 text-sm font-bold text-ink hover:border-line-strong"
          >
            Show
          </button>
        </form>
      </PageTitle>

      <Panel className="overflow-hidden p-0">
        <BetTable bets={bets} />
      </Panel>
      {bets.length === 150 ? (
        <p className="mt-3 text-sm text-ink-soft">These are the latest 150. Use the filters to find older ones.</p>
      ) : null}
    </div>
  );
}
