"use client";

import { useState } from "react";

import { GameGrid } from "@/components/game-grid";
import type { LobbyData } from "@/components/lobby";
import { Page, PageHero, Pill } from "@/components/page";
import { SOLO_GAMES, type GameCategory } from "@/lib/games";
import { useApi } from "@/lib/use-api";

const KINDS: Array<{ label: string; categories: GameCategory[] | null }> = [
  { label: "All", categories: null },
  { label: "Originals", categories: ["originals"] },
  { label: "Tables", categories: ["table"] },
  { label: "Machines", categories: ["slots", "instant"] },
];

/** Every game you play on your own. */
export function GamesPage() {
  const { data } = useApi<LobbyData>("/api/lobby");
  const [kind, setKind] = useState(0);
  const { categories } = KINDS[kind];
  const games = SOLO_GAMES.filter((game) => !categories || categories.includes(game.category)).sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );

  return (
    <Page>
      <PageHero
        title="Solo games"
        lead={`${SOLO_GAMES.length} games against the house. They're all open from level 1, and the house edge is on every one.`}
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Kind of game">
        {KINDS.map(({ label }, index) => (
          <Pill key={label} current={index === kind} onClick={() => setKind(index)}>
            {label}
          </Pill>
        ))}
      </div>
      <GameGrid games={games} disabled={data?.closed ?? []} large />
    </Page>
  );
}
