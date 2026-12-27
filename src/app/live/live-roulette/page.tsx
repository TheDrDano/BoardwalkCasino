import type { Metadata } from "next";

import { LiveRouletteGame } from "@/components/live/roulette-game";
import { currentUser } from "@/server/auth";
import { gameConfig } from "@/server/play";

export const metadata: Metadata = {
  title: "Live Roulette",
  description: "One wheel, one spin, everybody's chips on the same felt.",
};

export const dynamic = "force-dynamic";

export default async function LiveRoulettePage() {
  const user = await currentUser();
  const config = await gameConfig("live-roulette");

  return (
    <LiveRouletteGame
      signedIn={Boolean(user)}
      minBet={config.minBet}
      maxBet={config.maxBet}
    />
  );
}
