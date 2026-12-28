import type { Metadata } from "next";

import { LivePage } from "@/components/live-page";

export const metadata: Metadata = {
  title: "Live tables",
  description: "Crash, roulette, poker and blackjack with other players.",
};

export default function LiveTablesPage() {
  return <LivePage />;
}
