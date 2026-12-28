import type { Metadata } from "next";

import { GamesPage } from "@/components/games-page";

export const metadata: Metadata = {
  title: "Solo games",
  description: "Every game you play against the house.",
};

export default function SoloGamesPage() {
  return <GamesPage />;
}
