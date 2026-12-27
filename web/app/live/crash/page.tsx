import type { Metadata } from "next";

import { LiveRound } from "@/components/live/live-game";

export const metadata: Metadata = {
  title: "Crash",
  description: "Everyone rides the same curve. Cash out before it busts.",
};

export default function CrashPage() {
  return <LiveRound game="crash" />;
}
