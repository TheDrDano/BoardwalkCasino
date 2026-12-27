"use client";

import { useCallback, useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import { Badge, Button, Chips, Panel } from "@/components/ui";
import { CREDITS_PER_CHIP } from "@shared/chips.mjs";
import { cn } from "@/lib/utils";

/**
 * The Daily Cache and the two sweepstakes.
 *
 * ============================================================================
 * THE CHEST ANIMATION IS A GATE, NOT DECORATION.
 * ============================================================================
 *
 * The claim button disables the moment it is pressed and stays disabled through
 * the whole open sequence, so a double-tap on a slow connection cannot fire two
 * claims. The server refuses the second one anyway (the cooldown is enforced in
 * the UPDATE's WHERE clause), but a UI that lets you press a button which then
 * errors is a worse UI than one that does not let you press it twice.
 */

type Tier = { key: string; label: string; tokens: number; chance: number };
type Draw = {
  id: string;
  kind: string;
  label: string;
  closesAt: string;
  prizePool: number;
  myTickets: number;
  myWagered: number;
  entrantCount: number;
  ticketCount: number;
};
type Winner = { username: string; place: number; prize: number; tickets: number };
type Recent = {
  id: string;
  label: string;
  drawnAt: string | null;
  prizePool: number;
  winners: Winner[];
  entrantCount: number;
};

type Data = {
  signedIn: boolean;
  cache: { ready: boolean; nextAt: string; streak: number } | null;
  tiers: Tier[];
  sweepstakes: Draw[];
  recent: Recent[];
  ticketCost: number;
  pools: Record<string, { label: string; prizePool: number; places: number }>;
};

const TIER_ICONS: Record<string, string> = {
  shells: "star",
  bucket: "chips",
  crate: "ticket",
  chest: "gem",
  jackpot: "crown",
};

function countdown(iso: string, now: number) {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return "now";
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function RewardsPanel() {
  const { setBalance } = useRealtime();

  const [data, setData] = useState<Data | null>(null);
  const [opening, setOpening] = useState(false);
  const [reward, setReward] = useState<{ label: string; credits: number; streak: number; tier: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(() => {
    fetch("/api/rewards")
      .then((response) => response.json())
      .then(setData)
      .catch(() => setError("Could not load rewards."));
  }, []);

  useEffect(load, [load]);

  // One ticking clock for every countdown on the panel.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // A draw landing anywhere on the site refreshes this panel, so the winners
  // and the new window appear without a reload.
  useChannel("lobby", (message: Message) => {
    if (message.t === "sweepstakes:drawn" || message.t === "sweepstakes:open") load();
  });

  const claim = async () => {
    if (opening) return;
    setOpening(true);
    setError(null);
    setReward(null);

    try {
      const response = await fetch("/api/rewards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cache" }),
      });
      const result = await response.json();

      if (!result.ok) {
        setError("Not ready yet — check the timer.");
        load();
        return;
      }

      // Hold the closed chest for a beat so the reveal reads as an opening
      // rather than a number swapping in place.
      await new Promise((resolve) => setTimeout(resolve, 900));

      setReward(result);
      setBalance(result.balance);
      load();
    } catch {
      setError("Something went wrong.");
    } finally {
      setOpening(false);
    }
  };

  if (!data) {
    return (
      <Panel className="text-center text-sm text-ink-faint">Loading rewards…</Panel>
    );
  }

  return (
    <div className="space-y-4">
      {/* ------------------------------------------------------ daily cache */}
      <Panel className="relative overflow-hidden">
        <div className="flex flex-wrap items-center gap-4">
          <div
            className={cn(
              "flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-2 transition-all",
              reward
                ? "animate-pop border-sunshine bg-sunshine-wash"
                : opening
                  ? "animate-pulse-glow border-coral bg-coral-wash"
                  : data.cache?.ready
                    ? "border-coral bg-coral-wash"
                    : "border-line bg-mist",
            )}
          >
            <Icon
              name={reward ? (TIER_ICONS[reward.tier] ?? "gem") : "ticket"}
              size={44}
              className={
                reward ? "text-sunshine-deep" : data.cache?.ready ? "text-coral" : "text-ink-faint"
              }
            />
          </div>

          <div className="min-w-[200px] flex-1">
            <h2 className="flex items-center gap-2 text-lg font-black text-ink">
              Daily Cache
              {data.cache?.streak ? (
                <Badge tone="sunshine">{data.cache.streak}-day streak</Badge>
              ) : null}
            </h2>

            {reward ? (
              <p className="mt-1 text-sm font-bold text-grass">
                {reward.label} — <Chips credits={reward.credits} className="text-grass" />
              </p>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">
                A free crate every 20 hours. Keep the streak going and it pays up to double.
              </p>
            )}

            <p className="mt-1 text-xs text-ink-faint">
              {data.cache?.ready
                ? "Ready to open."
                : data.cache
                  ? `Next crate in ${countdown(data.cache.nextAt, now)}`
                  : "Sign in to claim."}
            </p>
          </div>

          <Button
            variant="cash"
            className="px-6 py-3"
            onClick={claim}
            disabled={!data.signedIn || !data.cache?.ready || opening}
          >
            {opening ? "Opening…" : data.cache?.ready ? "Open crate" : "Not yet"}
          </Button>
        </div>

        {error ? <p className="mt-3 text-xs font-bold text-berry">{error}</p> : null}

        <div className="mt-4 flex flex-wrap gap-1.5 border-t-2 border-line pt-3">
          {data.tiers.map((tier) => (
            <span
              key={tier.key}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border-2 px-2 py-1 text-[11px] font-bold",
                reward?.tier === tier.key
                  ? "border-sunshine bg-sunshine-wash text-ink"
                  : "border-line bg-mist text-ink-faint",
              )}
            >
              <Icon name={TIER_ICONS[tier.key] ?? "star"} size={13} />
              {tier.tokens.toLocaleString()}
              <span className="text-ink-faint/70">{tier.chance}%</span>
            </span>
          ))}
        </div>
      </Panel>

      {/* ------------------------------------------------------ sweepstakes */}
      <div className="grid gap-4 sm:grid-cols-2">
        {data.sweepstakes.map((draw) => (
          <Panel key={draw.id} className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-black text-ink">{draw.label}</h3>
                <p className="text-xs text-ink-faint">
                  closes in {countdown(draw.closesAt, now)}
                </p>
              </div>
              <Badge tone="coral">
                <Chips credits={draw.prizePool} compact />
              </Badge>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg border-2 border-line bg-mist px-2 py-1.5">
                <p className="text-[10px] uppercase tracking-wide text-ink-faint">Your tickets</p>
                <p className="tnum text-lg font-black text-coral">{draw.myTickets}</p>
              </div>
              <div className="rounded-lg border-2 border-line bg-mist px-2 py-1.5">
                <p className="text-[10px] uppercase tracking-wide text-ink-faint">Entrants</p>
                <p className="tnum text-lg font-black text-ink">{draw.entrantCount}</p>
              </div>
              <div className="rounded-lg border-2 border-line bg-mist px-2 py-1.5">
                <p className="text-[10px] uppercase tracking-wide text-ink-faint">All tickets</p>
                <p className="tnum text-lg font-black text-ink">{draw.ticketCount}</p>
              </div>
            </div>

            {/* More tickets is better odds, never a guaranteed win — saying so
                here stops the leaderboard reading as a queue. */}
            <p className="text-[11px] leading-relaxed text-ink-faint">
              One ticket per {(data.ticketCost / CREDITS_PER_CHIP).toLocaleString()} tokens wagered
              on any game. Winners are drawn at random, weighted by tickets — more tickets is better
              odds, not a guaranteed place.
            </p>
          </Panel>
        ))}
      </div>

      {/* -------------------------------------------------------- past draws */}
      {data.recent.length > 0 ? (
        <Panel className="p-0">
          <h3 className="border-b-2 border-line px-4 py-3 text-sm font-black uppercase tracking-wider text-ink-faint">
            Recent draws
          </h3>
          {data.recent.map((draw) => (
            <div key={draw.id} className="border-b border-line/60 px-4 py-3 last:border-0">
              <p className="mb-1.5 flex items-center gap-2 text-xs font-black text-ink">
                {draw.label}
                <span className="font-normal text-ink-faint">
                  {draw.drawnAt ? new Date(draw.drawnAt).toLocaleString() : ""} ·{" "}
                  {draw.entrantCount} entrants
                </span>
              </p>
              <div className="flex flex-wrap gap-1.5">
                {draw.winners.length === 0 ? (
                  <span className="text-xs text-ink-faint">No entrants — pool rolled over.</span>
                ) : (
                  draw.winners.map((winner) => (
                    <span
                      key={winner.place}
                      className="inline-flex items-center gap-1.5 rounded-lg border-2 border-line bg-mist px-2 py-1 text-[11px] font-bold"
                    >
                      <Icon
                        name="trophy"
                        size={12}
                        className={winner.place === 1 ? "text-sunshine-deep" : "text-ink-faint"}
                      />
                      #{winner.place} {winner.username}
                      <Chips credits={winner.prize} compact className="text-grass" />
                    </span>
                  ))
                )}
              </div>
            </div>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}
