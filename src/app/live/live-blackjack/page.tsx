import type { Metadata } from "next";

import { LiveBlackjackGame } from "@/components/live/blackjack-game";
import { currentUser } from "@/server/auth";

export const metadata: Metadata = {
  title: "Live Blackjack",
  description: "Shared shoe, shared dealer, up to five seats.",
};

export const dynamic = "force-dynamic";

export default async function LiveBlackjackPage() {
  const user = await currentUser();
  return <LiveBlackjackGame signedIn={Boolean(user)} />;
}
