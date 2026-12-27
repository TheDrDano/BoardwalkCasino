"use client";

import { useState } from "react";

import { useRealtime } from "@/components/realtime-provider";
import { Button, Panel } from "@/components/ui";
import { formatChips } from "@shared/chips.mjs";

type Fairness = { serverSeedHash: string; clientSeed: string; nonce: number };

/**
 * Seed rotation and the daily bonus.
 *
 * Rotating is what OPENS the commitment: the outgoing server seed is revealed
 * in the response, and every bet made under it becomes checkable. The copy says
 * so, because a "rotate seeds" button with no explanation looks like a
 * superstition feature rather than the audit trail it is.
 */
export function SeedControls({
  initial,
  bonusEligible,
  lastBonusAt,
}: {
  initial: Fairness;
  bonusEligible: boolean;
  lastBonusAt: string | null;
}) {
  const { setBalance } = useRealtime();

  const [active, setActive] = useState<Fairness>(initial);
  const [revealed, setRevealed] = useState<(Fairness & { serverSeed: string }) | null>(null);
  const [clientSeed, setClientSeed] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const rotate = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rotate-seed", clientSeed: clientSeed.trim() || undefined }),
      });
      const data = await response.json();
      if (response.ok) {
        setActive(data.active);
        setRevealed(data.revealed);
        setClientSeed("");
      } else {
        setMessage(data.error ?? "Could not rotate.");
      }
    } finally {
      setBusy(false);
    }
  };

  const claimBonus = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/me", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bonus" }),
      });
      const data = await response.json();
      if (data.ok) {
        setBalance(data.balance);
        setMessage(`Claimed ${formatChips(data.amount)} chips.`);
      } else {
        setMessage(
          data.reason === "too-rich"
            ? "The bonus is for players who have run low — spend some first."
            : "Already claimed today. Come back tomorrow.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel className="space-y-3">
        <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">Daily bonus</h2>
        <p className="text-xs leading-relaxed text-ink-soft">
          1,000 free chips, once a day, for anyone under 2,000. There is no way to buy chips here,
          so this is the only tap.
        </p>
        <Button variant="cash" className="w-full" onClick={claimBonus} disabled={busy || !bonusEligible}>
          {bonusEligible ? "Claim 1,000 chips" : "Balance too high"}
        </Button>
        {lastBonusAt ? (
          <p className="text-[11px] text-ink-faint">
            Last claimed {new Date(lastBonusAt).toLocaleString()}
          </p>
        ) : null}
      </Panel>

    </div>
  );
}
