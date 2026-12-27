"use client";

import { SoloGame, type Fairness, type RoundView } from "@/components/play/solo-game";
import { useSession } from "@/components/session";
import { Loading } from "@/components/ui";
import type { GameMeta } from "@/lib/games";
import { useApi } from "@/lib/use-api";

export type GameSetup = {
  config: { minBet: number; maxBet: number; houseEdgeBp: number; enabled: boolean };
  round: RoundView | null;
  fairness: Fairness | null;
};

/** Loads the limits, and the round you left open, and then starts the game. */
export function PlayGame({ game }: { game: GameMeta }) {
  const { user, status } = useSession();
  const { data, error } = useApi<GameSetup>(`/api/games/${game.key}`);

  if (!data || status === "loading") return <Loading error={error} />;

  return (
    <SoloGame
      game={game}
      config={data.config}
      signedIn={Boolean(user)}
      initialRound={data.round}
      initialFairness={data.fairness}
    />
  );
}
