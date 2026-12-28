"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { GameGrid } from "@/components/game-grid";
import { Icon } from "@/components/icons";
import { linkButton } from "@/components/link-button";
import { Block, HeroCard, Page, PageHero } from "@/components/page";
import { useRealtime } from "@/components/realtime-provider";
import { useSession } from "@/components/session";
import { Avatar, Chips, EmptyState, Multiplier, Panel } from "@/components/ui";
import { GAMES, GAMES_BY_KEY, type GameCategory } from "@/lib/games";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";

type Player = { id: string; username: string; avatarHue: number; avatarKey: string | null };
export type LobbyData = {
  closed: string[];
  biggest: Array<Player & { game: string; multiplier: number; profit: number }>;
  leaders: Array<Player & { profit: number; wagered: number; bets: number }>;
  today: { bets: number; wagered: number; paid: number; players: number };
};

const gamesIn = (...categories: GameCategory[]) =>
  GAMES.filter((game) => categories.includes(game.category)).sort((a, b) => a.sortOrder - b.sortOrder);
const LIVE = gamesIn("live");
const ORIGINALS = gamesIn("originals");
const TABLES = gamesIn("table", "slots", "instant");

const seeAll = (href: string, text: string) => (
  <Link href={href} className="text-sm font-bold text-sea-deep hover:underline">
    {text}
  </Link>
);

/** The lobby. The games are part of the page; the numbers and names come from the home server. */
export function Lobby() {
  const { user } = useSession();
  const { balance } = useRealtime();
  const { data } = useApi<LobbyData>("/api/lobby");
  const closed = data?.closed ?? [];

  return (
    <Page>
      <PageHero
        large
        title={
          <>
            {GAMES.length} games
            <br />
            <span className="text-coral">on the pier.</span>
          </>
        }
        lead={`${LIVE.length} of them live, against other players. Everything is played with free tokens: nothing costs money, and nothing pays out money.`}
        aside={
          user ? (
            <HeroCard label={`Welcome back, ${user.username}`}>
              <Chips credits={balance} className="text-2xl" />
            </HeroCard>
          ) : null
        }
      >
        <div className="flex flex-wrap gap-3">
          {user ? (
            <>
              <Link href="/live/crash" className={linkButton.primary}>
                <Icon name="rocket" size={20} /> Play Crash
              </Link>
              <Link href="/games" className={linkButton.plain}>
                <Icon name="dice" size={20} /> Solo games
              </Link>
            </>
          ) : (
            <>
              <Link href="/register" className={linkButton.primary}>
                Grab 5,000 free tokens
              </Link>
              <Link href="/about" className={linkButton.plain}>
                What this is
              </Link>
            </>
          )}
        </div>
      </PageHero>

      {/* Over the edge of the picture, so the page starts with something alive. */}
      <div className="relative z-10 mx-auto -mt-16 grid max-w-5xl grid-cols-2 gap-3 px-3 sm:-mt-18 sm:grid-cols-4 sm:px-6">
        <Today label="Bets today">{(data?.today.bets ?? 0).toLocaleString()}</Today>
        <Today label="Wagered today">
          <Chips credits={data?.today.wagered ?? 0} compact />
        </Today>
        <Today label="Paid out today">
          <Chips credits={data?.today.paid ?? 0} compact />
        </Today>
        <Today label="Players today">{(data?.today.players ?? 0).toLocaleString()}</Today>
      </div>

      <Block title="Live tables" note="One round for everybody, all day long." aside={seeAll("/live", "All live tables")}>
        <GameGrid games={LIVE} disabled={closed} />
      </Block>
      <Block title="Originals" note="Quick games against the house." aside={seeAll("/games", "All solo games")}>
        <GameGrid games={ORIGINALS} disabled={closed} />
      </Block>
      <Block title="Tables and machines" note="The casino classics, with the real rules.">
        <GameGrid games={TABLES} disabled={closed} />
      </Block>

      <div className="grid gap-6 lg:grid-cols-2">
        <Block title="Biggest hits today">
          <Panel className="p-0">
            {data?.biggest.length ? (
              data.biggest.map((bet) => (
                <Row key={bet.id} player={bet} detail={GAMES_BY_KEY[bet.game]?.name ?? bet.game}>
                  <Multiplier value={bet.multiplier} className="block text-base" />
                  <Chips credits={bet.profit} showSign compact className="text-xs text-grass-deep" />
                </Row>
              ))
            ) : (
              <EmptyState title="No big hits yet today" hint="The first one could be yours." />
            )}
          </Panel>
        </Block>

        <Block title="Winning the most today" aside={seeAll("/leaderboard", "All-time boards")}>
          <Panel className="p-0">
            {data?.leaders.length ? (
              data.leaders.map((player, index) => (
                <Row
                  key={player.id}
                  player={player}
                  place={index + 1}
                  detail={
                    <>
                      {player.bets.toLocaleString()} bets, <Chips credits={player.wagered} compact /> wagered
                    </>
                  }
                >
                  <Chips
                    credits={player.profit}
                    showSign
                    compact
                    className={cn("text-base", player.profit >= 0 ? "text-grass-deep" : "text-berry-deep")}
                  />
                </Row>
              ))
            ) : (
              <EmptyState title="Nobody has played yet today" />
            )}
          </Panel>
        </Block>
      </div>
    </Page>
  );
}

function Today({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-line bg-paper px-4 py-3 shadow-lg">
      <p className="text-xs font-bold text-ink-soft">{label}</p>
      <p className="tnum text-2xl font-black text-ink">{children}</p>
    </div>
  );
}

/** Gold, silver and bronze, and then a plain number. */
export function Place({ place }: { place: number }) {
  return (
    <span
      className={cn(
        "tnum flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black",
        place === 1
          ? "bg-sunshine text-navy"
          : place === 2
            ? "bg-[oklch(0.82_0.015_260)] text-navy"
            : place === 3
              ? "bg-[oklch(0.68_0.11_52)] text-white"
              : "text-ink-faint",
      )}
    >
      {place}
    </span>
  );
}

/** A player in a list, with something about them on the right. */
export function Row({
  player,
  place,
  detail,
  children,
}: {
  player: Player;
  place?: number;
  detail?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line/60 px-4 py-2.5 last:border-0">
      {place ? <Place place={place} /> : null}
      <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={34} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-ink">{player.username}</p>
        {detail ? <p className="truncate text-xs text-ink-faint">{detail}</p> : null}
      </div>
      <div className="shrink-0 text-right">{children}</div>
    </div>
  );
}
