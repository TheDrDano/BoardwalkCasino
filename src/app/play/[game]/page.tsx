import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SoloGame } from "@/components/play/solo-game";
import { GAMES_BY_KEY } from "@/lib/games";
import { currentUser } from "@/server/auth";
import { gameConfig, openRound, PlayError } from "@/server/play";
import { activeSeedPair } from "@/server/wallet";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ game: string }>;
}): Promise<Metadata> {
  const { game } = await params;
  const meta = GAMES_BY_KEY[game];
  return meta ? { title: meta.name, description: meta.tagline } : { title: "Game" };
}

export default async function PlayPage({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;

  const meta = GAMES_BY_KEY[game];
  // Live games have their own pages; sending someone to the solo shell for
  // Crash would render a bet panel that posts to an endpoint with no engine.
  if (!meta || meta.kind !== "solo") notFound();

  const user = await currentUser();

  let config;
  try {
    config = await gameConfig(game);
  } catch (error) {
    // A game in the catalogue with no game_configs row. The seed creates them,
    // so this means the seed did not run — worth failing loudly rather than
    // rendering a board whose first bet 404s.
    if (error instanceof PlayError) notFound();
    throw error;
  }

  // A round left open by a reload or a closed tab is resumed rather than lost.
  // The chips are already committed to it.
  const round = user && meta.stateful ? await openRound(user, game) : null;
  const pair = user ? await activeSeedPair(user.id) : null;

  return (
    <SoloGame
      game={meta}
      config={{
        minBet: config.minBet,
        maxBet: config.maxBet,
        houseEdgeBp: config.houseEdgeBp,
        enabled: config.enabled,
      }}
      signedIn={Boolean(user)}
      initialRound={round?.view ?? null}
      initialFairness={
        pair
          ? {
              serverSeedHash: pair.serverSeedHash,
              clientSeed: pair.clientSeed,
              nonce: pair.nonce,
            }
          : null
      }
    />
  );
}
