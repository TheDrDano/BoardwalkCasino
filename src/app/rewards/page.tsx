import type { Metadata } from "next";

import { RewardsPanel } from "@/components/rewards-panel";
import { currentUser } from "@/server/auth";

export const metadata = {
  title: "Rewards",
  description: "The Daily Cache, plus the daily and weekly prize draws.",
} satisfies Metadata;

export const dynamic = "force-dynamic";

export default async function RewardsPage() {
  // The panel fetches its own data so it can refresh when a draw lands over the
  // socket; this page only needs to exist and be signed-in aware.
  await currentUser();

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-5">
      <h1 className="sign-text mb-1 text-3xl font-black text-coral">Rewards</h1>
      <p className="mb-6 text-sm text-ink-soft">
        Free tokens, every day. Nothing here costs anything, and nothing here can be bought.
      </p>

      <RewardsPanel />
    </div>
  );
}
