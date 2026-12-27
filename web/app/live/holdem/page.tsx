import type { Metadata } from "next";

import { LiveTables } from "@/components/live/live-game";

export const metadata: Metadata = {
  title: "Texas Hold'em",
  description: "Real tables, real opponents. The house only takes rake.",
};

export default function HoldemPage() {
  return <LiveTables game="holdem" />;
}
