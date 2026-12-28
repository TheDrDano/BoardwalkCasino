"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { Place } from "@/components/lobby";
import { linkButton } from "@/components/link-button";
import { Block } from "@/components/page";
import { useChannel, useRealtime, type Message } from "@/components/realtime-provider";
import { Badge, Button, Chips, Loading, Panel, Stat } from "@/components/ui";
import { api, messageOf } from "@/lib/api";
import { CREDITS_PER_CHIP, DAILY_BONUS, DAILY_BONUS_CEILING, formatChips } from "@shared/chips.mjs";
import { cn } from "@/lib/utils";

/**
 * The daily crate, the top-up and the two prize draws.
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
    api<Data>("/api/rewards")
      .then(setData)
      .catch((problem) => setError(messageOf(problem)));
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
      const result = await api<any>("/api/rewards", { body: { action: "cache" } });

      if (!result.ok) {
        setError("Not ready yet. Check the timer.");
        load();
        return;
      }

      // Hold the closed chest for a beat so the reveal reads as an opening
      // rather than a number swapping in place.
      await new Promise((resolve) => setTimeout(resolve, 900));

      setReward(result);
      setBalance(result.balance);
      load();
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setOpening(false);
    }
  };

  if (!data) return <Loading error={error} />;

  const { cache } = data;
  return (
    <>
      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        {/* ---------------------------------------------------- daily cache */}
        <Panel className="flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex flex-1 flex-wrap items-center gap-6">
            <Crate state={reward ? "open" : opening ? "opening" : cache?.ready ? "ready" : "waiting"} />
            <div className="min-w-[220px] flex-1">
              <h2 className="flex flex-wrap items-center gap-2 text-2xl font-black text-ink">
                Daily crate
                {cache?.streak ? <Badge tone="sunshine">{cache.streak} days in a row</Badge> : null}
              </h2>
              {reward ? (
                <p className="mt-2 text-lg font-black text-grass-deep" role="status">
                  {reward.label}: <Chips credits={reward.credits} />
                </p>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  A free crate every 20 hours. Come back every day and it pays up to double.
                </p>
              )}
              {data.signedIn ? (
                <Button variant="cash" className="mt-4 px-7 py-3 text-base" onClick={claim} disabled={!cache?.ready || opening}>
                  {opening
                    ? "Opening…"
                    : cache?.ready
                      ? "Open the crate"
                      : cache
                        ? `Next one in ${countdown(cache.nextAt, now)}`
                        : "Not yet"}
                </Button>
              ) : (
                <Link href="/register" className={cn(linkButton.primary, "mt-4")}>
                  Make an account to open it
                </Link>
              )}
              {error ? <p role="alert" className="mt-3 text-sm font-bold text-berry-deep">{error}</p> : null}
            </div>
          </div>

          <div>
            <p className="mb-2 text-sm font-bold text-ink-soft">What can be in it</p>
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {data.tiers.map((tier) => (
                <li
                  key={tier.key}
                  className={cn(
                    "rounded-xl border-2 p-3 text-center",
                    reward?.tier === tier.key ? "border-sunshine bg-sunshine-wash" : "border-line bg-mist/60",
                  )}
                >
                  <Icon name={TIER_ICONS[tier.key] ?? "star"} size={24} className="mx-auto text-sunshine-deep" />
                  <p className="tnum mt-1.5 font-black text-ink">{tier.tokens.toLocaleString()}</p>
                  <p className="text-xs text-ink-soft">{tier.label}</p>
                  <p className="tnum mt-1 text-xs font-bold text-ink-faint">{tier.chance}%</p>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        {data.signedIn ? <DailyBonus /> : null}
      </div>

      {/* ------------------------------------------------------ sweepstakes */}
      <Block
        title="Prize draws"
        note={`One ticket for every ${(data.ticketCost / CREDITS_PER_CHIP).toLocaleString()} tokens you bet, on any game. More tickets is a better chance, not a sure prize.`}
      >
        <div className="grid gap-5 md:grid-cols-2">
          {data.sweepstakes.map((draw) => (
            <Panel key={draw.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-xl font-black text-ink">{draw.label}</h3>
                  <p className="text-sm text-ink-soft">Closes in {countdown(draw.closesAt, now)}</p>
                </div>
                <div className="text-right">
                  <Chips credits={draw.prizePool} compact className="text-2xl font-black text-ink" />
                  <p className="text-sm text-ink-soft">in prizes</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2">
                <Stat label="Your tickets" value={<span className="text-coral-deep">{draw.myTickets}</span>} />
                <Stat label="All tickets" value={draw.ticketCount} />
                <Stat label="Players in it" value={draw.entrantCount} />
              </div>
              {draw.ticketCount > 0 && draw.myTickets > 0 ? (
                <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-mist" title="Your part of the tickets">
                  <div
                    className="h-full rounded-full bg-coral"
                    style={{ width: `${Math.min(100, (draw.myTickets / draw.ticketCount) * 100)}%` }}
                  />
                </div>
              ) : null}
            </Panel>
          ))}
        </div>
      </Block>

      {/* -------------------------------------------------------- past draws */}
      {data.recent.length > 0 ? (
        <Block title="Who won">
          <Panel className="p-0">
            {data.recent.map((draw) => (
              <div key={draw.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line/60 px-4 py-3 last:border-0">
                <div className="min-w-[180px]">
                  <p className="font-bold text-ink">{draw.label}</p>
                  <p className="text-xs text-ink-faint">
                    {draw.drawnAt ? new Date(draw.drawnAt).toLocaleString() : ""}
                  </p>
                </div>
                <div className="flex flex-1 flex-wrap gap-2">
                  {draw.winners.length === 0 ? (
                    <span className="text-sm text-ink-soft">Nobody had a ticket, so the prize went to the next draw.</span>
                  ) : (
                    draw.winners.map((winner) => (
                      <span
                        key={winner.place}
                        className="inline-flex items-center gap-2 rounded-xl border-2 border-line bg-mist/60 px-3 py-1.5 text-sm font-bold text-ink"
                      >
                        <Place place={winner.place} />
                        {winner.username}
                        <Chips credits={winner.prize} compact className="text-grass-deep" />
                      </span>
                    ))
                  )}
                </div>
              </div>
            ))}
          </Panel>
        </Block>
      ) : null}
    </>
  );
}

/** The crate from the pier. Its lid comes off when it's opened. */
function Crate({ state }: { state: "waiting" | "ready" | "opening" | "open" }) {
  return (
    <svg
      viewBox="0 0 160 150"
      className={cn(
        "h-40 w-44 shrink-0",
        state === "opening" && "animate-quake [animation-iteration-count:infinite]",
        state === "waiting" && "opacity-60 saturate-50",
      )}
      aria-hidden
    >
      <ellipse cx="80" cy="138" rx="62" ry="8" fill="rgba(0,0,0,.22)" />
      {state === "open" ? (
        <g className="animate-pop" style={{ transformOrigin: "80px 60px" }}>
          <circle cx="80" cy="56" r="46" fill="var(--color-sunshine)" opacity="0.3" />
          {[[52, 58, 13], [80, 46, 17], [108, 58, 13], [66, 70, 12], [95, 71, 12]].map(([x, y, r]) => (
            <g key={x}>
              <circle cx={x} cy={y} r={r} fill="var(--color-sunshine)" stroke="var(--color-sunshine-deep)" strokeWidth="3" />
              <circle cx={x} cy={y} r={r * 0.5} fill="none" stroke="var(--color-sunshine-deep)" strokeWidth="2" />
            </g>
          ))}
        </g>
      ) : null}
      <g stroke="oklch(0.36 0.07 50)" strokeWidth="3" strokeLinejoin="round">
        <rect x="22" y="66" width="116" height="70" rx="5" fill="oklch(0.66 0.1 62)" />
        <path d="M22 89H138M22 113H138" fill="none" />
        <rect x="34" y="66" width="13" height="70" fill="oklch(0.57 0.1 56)" />
        <rect x="113" y="66" width="13" height="70" fill="oklch(0.57 0.1 56)" />
        <g transform={state === "open" ? "rotate(-24 22 60) translate(-10 -14)" : undefined}>
          <rect x="16" y="50" width="128" height="20" rx="5" fill="oklch(0.72 0.1 66)" />
        </g>
      </g>
      <circle cx="80" cy="101" r="17" fill="var(--color-coral)" stroke="oklch(0.36 0.07 50)" strokeWidth="3" />
      <path d="M69 104q5.5 -5 11 0t11 0M74 98a6.5 6.5 0 0 1 12 0" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

/** The top-up for someone who has run out. */
function DailyBonus() {
  const { balance, setBalance } = useRealtime();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const low = balance < DAILY_BONUS_CEILING;

  const claim = async () => {
    setBusy(true);
    try {
      const data = await api<{ ok: boolean; reason?: string; amount: number; balance: number }>("/api/me", {
        body: { action: "bonus" },
      });
      if (data.ok) setBalance(data.balance);
      setMessage(
        data.ok
          ? `${formatChips(data.amount)} tokens added.`
          : data.reason === "too-rich"
            ? "This one is for players who have run low."
            : "You already had it today. Come back tomorrow.",
      );
    } catch (problem) {
      setMessage(messageOf(problem));
    }
    setBusy(false);
  };

  return (
    <Panel className="flex flex-col p-5 sm:p-6">
      <Icon name="coin" size={36} className="text-sunshine-deep" />
      <h2 className="mt-3 text-2xl font-black text-ink">Running low?</h2>
      <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-soft">
        With less than {formatChips(DAILY_BONUS_CEILING)} tokens you can get {formatChips(DAILY_BONUS)} for free,
        once a day. Tokens can&apos;t be bought here, so nobody has to.
      </p>
      <Button className="mt-4 w-full py-3" onClick={claim} disabled={busy || !low}>
        {low ? `Get ${formatChips(DAILY_BONUS)} tokens` : "You have plenty"}
      </Button>
      {message ? (
        <p role="status" className="mt-3 text-sm font-bold text-ink">
          {message}
        </p>
      ) : null}
    </Panel>
  );
}
