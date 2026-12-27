import type { Metadata } from "next";

import { PlayGame } from "@/components/play/play-game";
import { GAMES_BY_KEY, SOLO_GAMES } from "@/lib/games";

type Props = { params: Promise<{ game: string }> };

/** One file per game. Any other address is a 404. */
export const dynamicParams = false;
export const generateStaticParams = () => SOLO_GAMES.map((game) => ({ game: game.key }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const meta = GAMES_BY_KEY[(await params).game];
  return { title: meta.name, description: meta.tagline };
}

export default async function PlayPage({ params }: Props) {
  return <PlayGame game={GAMES_BY_KEY[(await params).game]} />;
}
