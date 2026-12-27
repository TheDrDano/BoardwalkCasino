import type { Metadata } from "next";

import { LiveTables } from "@/components/live/live-game";

export const metadata: Metadata = {
  title: "Live Blackjack",
  description: "Shared shoe, shared dealer, up to five seats.",
};

export default function LiveBlackjackPage() {
  return <LiveTables game="live-blackjack" />;
}
