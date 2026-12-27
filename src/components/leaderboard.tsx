"use client";

import { Avatar, Chips, Loading, Multiplier, Panel } from "@/components/ui";
import { GAMES_BY_KEY } from "@/lib/games";
import { useApi } from "@/lib/use-api";
import { timeAgo } from "@/lib/utils";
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
  if (!data) return <Loading error={error} />;

  return (
    <div className="mx-auto max-w-6xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Leaderboard</h1>
      <p className="mb-6 text-sm text-ink-soft">
        Who has the most, who won the most today, and who plays the most.
      </p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-sunshine-deep">
            Deepest pockets
          </h2>
          <div>
            {data.richest.map((player, index) => (
              <div
                key={player.id}
                className="flex items-center gap-2.5 border-b border-line/30 px-4 py-2.5 last:border-0"
              >
                <span className="tnum w-5 text-xs font-black text-ink-faint">{index + 1}</span>
                <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={26} />
                <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink-soft">
                  {player.username}
                </span>
                <Chips credits={player.balance} compact className="text-xs text-sunshine-deep" />
              </div>
            ))}
          </div>
        </Panel>

        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-grass">
            Biggest wins · 24h
          </h2>
          <div>
            {data.wins.length === 0 ? (
              <p className="py-10 text-center text-xs text-ink-faint">Nothing yet today.</p>
            ) : (
              data.wins.map((bet) => (
                <div
                  key={bet.id}
                  className="flex items-center gap-2.5 border-b border-line/30 px-4 py-2.5 last:border-0"
                >
                  <Avatar name={bet.username} hue={bet.avatarHue} avatarKey={bet.avatarKey} size={26} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-ink-soft">{bet.username}</p>
                    <p className="truncate text-[10px] text-ink-faint">
                      {GAMES_BY_KEY[bet.game]?.name ?? bet.game} · {timeAgo(bet.createdAt)}
                    </p>
                  </div>
                  <div className="text-right">
                    <Multiplier value={bet.multiplier} className="block text-xs" />
                    <Chips credits={bet.profit} showSign compact className="text-[10px] text-grass" />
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
            {data.busiest.map((player, index) => (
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
                      {formatChips(player.totalWon - player.totalWagered)}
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
