import type { Metadata } from "next";

import { HoldemGame } from "@/components/live/holdem-game";
import { currentUser } from "@/server/auth";

export const metadata: Metadata = {
  title: "Texas Hold'em",
  description: "Real tables, real opponents. The house only takes rake.",
};

export const dynamic = "force-dynamic";

export default async function HoldemPage() {
  const user = await currentUser();
  // The table list, seats and stakes all arrive over the socket — the realtime
  // service owns them, and reading them from Postgres here would show a
  // snapshot that is already stale by the time it paints.
  return <HoldemGame signedIn={Boolean(user)} />;
}
