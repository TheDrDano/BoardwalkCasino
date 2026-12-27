import type { Metadata } from "next";

import { Levels } from "@/components/levels";

export const metadata: Metadata = {
  title: "Levels",
  description: "What each level takes, and what it opens up.",
};

export default function LevelsPage() {
  return <Levels />;
}
