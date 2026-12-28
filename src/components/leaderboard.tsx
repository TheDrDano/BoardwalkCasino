"use client";

import { Place, Row } from "@/components/lobby";
import { CardTitle, Page, PageHero } from "@/components/page";
import { Avatar, Chips, EmptyState, Loading, Multiplier, Panel } from "@/components/ui";
import { GAMES_BY_KEY } from "@/lib/games";
import { useApi } from "@/lib/use-api";
import { cn, timeAgo } from "@/lib/utils";
import { formatChips } from "@shared/chips.mjs";

type Player = { id: string; username: string; avatarHue: number; avatarKey: string | null };
type Ranked = Player & { balance: number; totalWagered: number; totalWon: number };
type Boards = {
  richest: Ranked[];
  wins: Array<Player & { game: string; multiplier: number; profit: number; createdAt: string }>;
  busiest: Ranked[];
};

export function Leaderboard() {
  const { data, error } = useApi<Boards>("/api/leaderboard");

  return (
    <Page>
      <PageHero title="Leaders" lead="Who has the most, who hit the biggest today, and who plays the most." />
      {data ? <Boards data={data} /> : <Loading error={error} />}
    </Page>
  );
}

function Boards({ data }: { data: Boards }) {
  return (
    <>
      <Podium players={data.richest.slice(0, 3)} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel className="p-0">
          <CardTitle>Deepest pockets</CardTitle>
          {data.richest.length > 3 ? (
            data.richest.slice(3).map((player, index) => (
              <Row key={player.id} player={player} place={index + 4}>
                <Chips credits={player.balance} compact className="text-sm text-ink" />
              </Row>
            ))
          ) : (
            <EmptyState title="Fourth place is still free" />
          )}
        </Panel>

        <Panel className="p-0">
          <CardTitle>Biggest hits today</CardTitle>
          {data.wins.length > 0 ? (
            data.wins.map((bet, index) => (
              <Row
                key={bet.id}
                player={bet}
                place={index + 1}
                detail={`${GAMES_BY_KEY[bet.game]?.name ?? bet.game}, ${timeAgo(bet.createdAt)}`}
              >
                <Multiplier value={bet.multiplier} className="block text-sm" />
                <Chips credits={bet.profit} showSign compact className="text-xs text-grass-deep" />
              </Row>
            ))
          ) : (
            <EmptyState title="Nothing yet today" />
          )}
        </Panel>

        <Panel className="p-0">
          <CardTitle>Most wagered, all time</CardTitle>
          {data.busiest.map((player, index) => {
            const net = player.totalWon - player.totalWagered;
            return (
              <Row
                key={player.id}
                player={player}
                place={index + 1}
                detail={
                  player.totalWagered === 0 ? "No bets yet" : <>
                    {net >= 0 ? "Up " : "Down "}
                    <span className={net >= 0 ? "text-grass-deep" : "text-berry-deep"}>{formatChips(Math.abs(net))}</span>
                  </>
                }
              >
                <Chips credits={player.totalWagered} compact className="text-sm text-ink" />
              </Row>
            );
          })}
        </Panel>
      </div>
    </>
  );
}

/** The three richest, on a stand: second, first, third. */
function Podium({ players }: { players: Ranked[] }) {
  const steps = [
    { place: 2, height: "h-20 sm:h-24", order: "order-1" },
    { place: 1, height: "h-28 sm:h-36", order: "order-2" },
    { place: 3, height: "h-14 sm:h-16", order: "order-3" },
  ].filter(({ place }) => players[place - 1]);

  return (
    <Panel className="px-3 pb-0 pt-6 sm:px-8">
      <h2 className="text-center text-xl font-black text-ink">The richest on the pier</h2>
      <div className="mx-auto mt-6 grid max-w-3xl grid-cols-3 items-end gap-2 sm:gap-5">
        {steps.map(({ place, height, order }) => {
          const player = players[place - 1];
          return (
            <div key={player.id} className={cn("min-w-0 text-center", order)}>
              <Avatar
                name={player.username}
                hue={player.avatarHue}
                avatarKey={player.avatarKey}
                size={place === 1 ? 84 : 64}
                className={cn("ring-4", place === 1 ? "ring-sunshine" : "ring-line-strong")}
              />
              <p className="mt-2 truncate font-black text-ink">{player.username}</p>
              <Chips credits={player.balance} compact className="text-sm text-ink-soft" />
              <div
                className={cn(
                  "mt-3 flex justify-center rounded-t-2xl border-2 border-b-0 border-line pt-3",
                  height,
                  place === 1 ? "bg-sunshine-wash" : "bg-mist",
                )}
              >
                <Place place={place} />
              </div>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
