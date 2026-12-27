import type { Metadata } from "next";

import { LiveRound } from "@/components/live/live-game";

export const metadata: Metadata = {
  title: "Live Roulette",
  description: "One wheel, one spin, everybody's chips on the same felt.",
};

export default function LiveRoulettePage() {
  return <LiveRound game="live-roulette" />;
}
