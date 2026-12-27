import type { Metadata } from "next";

import { CrashGame } from "@/components/live/crash-game";
import { currentUser } from "@/server/auth";
import { gameConfig } from "@/server/play";

export const metadata: Metadata = {
  title: "Crash",
  description: "Everyone rides the same curve. Cash out before it busts.",
};

export const dynamic = "force-dynamic";

export default async function CrashPage() {
  const user = await currentUser();
  const config = await gameConfig("crash");

  return (
    <CrashGame
      signedIn={Boolean(user)}
      minBet={config.minBet}
      maxBet={config.maxBet}
      enabled={config.enabled}
    />
  );
}
