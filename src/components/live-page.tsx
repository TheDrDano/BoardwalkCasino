"use client";

import Link from "next/link";

import { ArtDefs } from "@/components/play/art";
import { GamePicture } from "@/components/play/pictures";
import { HeroCard, Page, PageHero } from "@/components/page";
import { useRealtime } from "@/components/realtime-provider";
import { useUnlocked } from "@/components/live/live-ui";
import { useSession } from "@/components/session";
import { Badge } from "@/components/ui";
import type { LobbyData } from "@/components/lobby";
import { GAMES, gameHref, maxWinLabel, type GameMeta } from "@/lib/games";
import { useApi } from "@/lib/use-api";
import { cn } from "@/lib/utils";
import { UNLOCKS } from "@shared/levels.mjs";

/** How each one works, in a sentence or two more than fits in the lobby. */
const ABOUT: Record<string, { text: string; feature: keyof typeof UNLOCKS }> = {
  crash: {
    text: "A rocket goes up and the multiplier with it. Cash out before it bursts, or let auto cash out do it for you.",
    feature: "liveRounds",
  },
  "live-roulette": {
    text: "Twenty seconds to put your chips down, and then the ball decides for everybody at once.",
    feature: "liveRounds",
  },
  holdem: {
    text: "No-limit poker against other players. Take a seat at a house table, or open one of your own.",
    feature: "liveTables",
  },
  "live-blackjack": {
    text: "Five seats, one dealer and one shoe. The running count is on the table, so you can learn to count.",
    feature: "liveTables",
  },
};

const LIVE = GAMES.filter((game) => game.kind === "live").sort((a, b) => a.sortOrder - b.sortOrder);

/** Every game you play with other people. */
export function LivePage() {
  const { online } = useRealtime();
  const { data } = useApi<LobbyData>("/api/lobby");

  return (
    <Page>
      <PageHero
        title="Live tables"
        lead="The same round for everybody, with other people at the table and a chat next to it."
        aside={
          <HeroCard label="Online now">
            <span className="tnum">{online}</span>
          </HeroCard>
        }
      />
      <ArtDefs />
      <div className="grid gap-4 md:grid-cols-2">
        {LIVE.map((game) => (
          <LiveGame key={game.key} game={game} closed={data?.closed.includes(game.key) ?? false} />
        ))}
      </div>
    </Page>
  );
}

function LiveGame({ game, closed }: { game: GameMeta; closed: boolean }) {
  const { user } = useSession();
  const { text, feature } = ABOUT[game.key];
  const unlocked = useUnlocked(feature);

  const card = (
    <div
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-card border-2 border-line bg-paper transition-all",
        closed ? "opacity-50 saturate-0" : "group-hover:-translate-y-1 group-hover:border-line-strong group-hover:shadow-xl",
      )}
    >
      <GamePicture game={game.key} className="h-40 sm:h-52" />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-black text-ink">{game.name}</h2>
          {closed ? (
            <Badge tone="berry">Closed</Badge>
          ) : user && !unlocked ? (
            <Badge tone="sunshine">Opens at level {UNLOCKS[feature]}</Badge>
          ) : (
            <Badge tone="berry">Live</Badge>
          )}
        </div>
        <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-soft">{text}</p>
        <p className="mt-4 flex justify-between border-t-2 border-line pt-3 text-sm font-bold">
          <span className="text-ink-faint">{game.edgeLabel}</span>
          <span className="text-sunshine-deep">{maxWinLabel(game)}</span>
        </p>
      </div>
    </div>
  );
  return closed ? (
    <div aria-disabled className="cursor-not-allowed">
      {card}
    </div>
  ) : (
    <Link href={gameHref(game)} className="group block">
      {card}
    </Link>
  );
}
