import type { Metadata } from "next";

import { Page, PageHero } from "@/components/page";
import { RewardsPanel } from "@/components/rewards-panel";

export const metadata: Metadata = {
  title: "Rewards",
  description: "The daily crate, and the daily and weekly prize draws.",
};

export default function RewardsPage() {
  return (
    <Page>
      <PageHero title="Rewards" lead="Free tokens, every day: a crate to open, a top-up when you run low, and two prize draws." />
      <RewardsPanel />
    </Page>
  );
}
