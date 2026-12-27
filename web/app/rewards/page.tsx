import type { Metadata } from "next";

import { RewardsPanel } from "@/components/rewards-panel";

export const metadata: Metadata = {
  title: "Rewards",
  description: "The Daily Cache, plus the daily and weekly prize draws.",
};

export default function RewardsPage() {
  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Rewards</h1>
      <p className="mb-6 text-sm text-ink-soft">Free tokens, every day.</p>
      <RewardsPanel />
    </div>
  );
}
