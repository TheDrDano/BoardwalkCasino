"use client";

import Link from "next/link";

import { GameGrid } from "@/components/game-grid";
import { Icon } from "@/components/icons";
import { PierScene } from "@/components/play/pictures";
import { useSession } from "@/components/session";
import { Avatar, Chips, Multiplier, Panel } from "@/components/ui";
import { CATEGORY_LABELS, GAMES, GAMES_BY_KEY, type GameCategory } from "@/lib/games";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type Player = { id: string; username: string; avatarHue: number; avatarKey: string | null };
type LobbyData = {
  closed: string[];
  biggest: Array<Player & { game: string; multiplier: number; profit: number }>;
  leaders: Array<Player & { profit: number; wagered: number; bets: number }>;
  today: { bets: number; wagered: number; paid: number; players: number };
};

const ROWS: Array<{ label: string; categories: GameCategory[] }> = [
  { label: CATEGORY_LABELS.live, categories: ["live"] },
  { label: CATEGORY_LABELS.originals, categories: ["originals"] },
  { label: "Tables and machines", categories: ["table", "slots", "instant"] },
];
const BY_ROW = ROWS.map(({ label, categories }) => ({
  label,
  games: GAMES.filter((game) => categories.includes(game.category)).sort((a, b) => a.sortOrder - b.sortOrder),
}));
const LIVE = GAMES.filter((game) => game.kind === "live").length;

/** The lobby. The games are part of the page; the numbers and names come from the home server. */
export function Lobby() {
  const { user } = useSession();
  const { data } = useApi<LobbyData>("/api/lobby");
  const biggest = data?.biggest ?? [];
  const leaders = data?.leaders ?? [];

  return (
    <div className="mx-auto max-w-[1800px] px-3 py-6 sm:px-5">
      {/* ------------------------------------------------------------- hero */}
      <section className="relative mb-8 overflow-hidden rounded-3xl bg-ink p-6 pb-28 text-white shadow-lg sm:p-10 sm:pb-36">
        <PierScene />
        {/* The words have to stay easy to read over the lights. */}
        <div className="absolute inset-0 max-sm:bg-[rgba(15,10,40,.35)] bg-linear-to-r from-[rgba(15,10,40,.72)] via-[rgba(15,10,40,.3)] via-45% to-transparent" />
        <div className="relative max-w-2xl">
          <p className="mb-2 inline-flex items-center gap-2 rounded-full border-2 border-coral/30 bg-coral-wash px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-coral-deep">
            <Icon name="ticket" size={14} />
            Free tokens · no deposits · no cash out
          </p>
          <h1 className="text-4xl font-black leading-[1.05] tracking-tight [text-shadow:0_3px_0_rgba(0,0,0,.35)] sm:text-6xl">
            {GAMES.length} games
            <br />
            <span className="text-coral">on the pier.</span>
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-white/90">
            {LIVE} of them live, against other players. Everything is played with free tokens:
            nothing costs money, and nothing pays out money.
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
            {(data?.today.bets ?? 0).toLocaleString()}
          </p>
        </Panel>
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Wagered · 24h</p>
          <p className="text-2xl font-black text-sunshine-deep">
            <Chips credits={data?.today.wagered ?? 0} compact />
          </p>
        </Panel>
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">Paid out · 24h</p>
          <p className="text-2xl font-black text-grass">
            <Chips credits={data?.today.paid ?? 0} compact />
          </p>
        </Panel>
        <Panel className="py-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-ink-faint">
            Players · 24h
          </p>
          <p className="tnum text-2xl font-black text-ink">
            {(data?.today.players ?? 0).toLocaleString()}
          </p>
        </Panel>
      </section>

      {/* --------------------------------------------------------- big wins */}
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
                  <Avatar name={bet.username} hue={bet.avatarHue} avatarKey={bet.avatarKey} size={26} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink-soft">{bet.username}</p>
                    <p className="truncate text-[10px] text-ink-faint">
                      {GAMES_BY_KEY[bet.game]?.name ?? bet.game}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <Multiplier value={bet.multiplier} className="block text-sm" />
                  <Chips
                    credits={bet.profit}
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
              const { profit } = player;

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

                  <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={28} />

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-ink">{player.username}</p>
                    <p className="text-[10px] text-ink-faint">
                      {player.bets.toLocaleString()} bets ·{" "}
                      <Chips credits={player.wagered} compact /> wagered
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
      {BY_ROW.map(({ label, games }) => (
        <section key={label} className="mb-8">
          <h2 className="mb-3 text-sm font-black uppercase tracking-wider text-ink-faint">
            {label}
          </h2>
          <GameGrid games={games} disabled={data?.closed ?? []} />
        </section>
      ))}
    </div>
  );
}
