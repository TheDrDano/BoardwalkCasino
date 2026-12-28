"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AccountSettings } from "@/components/account-settings";
import { Icon } from "@/components/icons";
import { LevelPanel } from "@/components/level-badge";
import { CardTitle, HeroCard, Page, PageHero, Pill } from "@/components/page";
import { useSession } from "@/components/session";
import { Avatar, Badge, Button, Chips, Loading, Multiplier, Panel, Stat } from "@/components/ui";
import { GOOGLE_ERRORS } from "@/lib/actions";
import { api } from "@/lib/api";
import { GAMES_BY_KEY } from "@/lib/games";
import { useApi } from "@/lib/use-api";
import { cn, timeAgo } from "@/lib/utils";

export type ProfileUser = {
  username: string;
  email: string | null;
  role: string;
  balance: number;
  avatarHue: number;
  avatarKey: string | null;
  totalWagered: number;
  totalWon: number;
  levelOverride: number | null;
  betCount: number;
  biggestMultiplier: number;
  createdAt: string;
  hasPassword: boolean;
  hasGoogle: boolean;
};

type ProfileData = {
  user: ProfileUser;
  fairness: { serverSeedHash: string; clientSeed: string; nonce: number };
  bonus: { eligible: boolean; lastClaimedAt: string | null };
  recent: Array<{
    id: string;
    game: string;
    stake: number;
    multiplier: number;
    profit: number;
    nonce: number | null;
    createdAt: string;
  }>;
};

/** What someone who just came back from Google needs to know. */
function readNotice(): { text: string; bad?: boolean } | null {
  const params = new URLSearchParams(location.search);
  const error = GOOGLE_ERRORS[params.get("error") ?? ""];
  if (error) return { text: error, bad: true };
  if (params.has("welcome")) {
    return { text: "You're in, with 5,000 tokens. You can pick your own username in Settings." };
  }
  if (params.get("google") === "connected") {
    return { text: "Google is connected. You can sign in with it from now on." };
  }
  return null;
}

const TABS = {
  overview: { href: "/me", label: "Overview" },
  bets: { href: "/me/bets", label: "Bets" },
  settings: { href: "/me/settings", label: "Settings" },
};

export function Profile({ tab }: { tab: keyof typeof TABS }) {
  const router = useRouter();
  const { user: signedIn, status, refresh } = useSession();
  const { data, error, reload } = useApi<ProfileData>("/api/me");

  const [notice, setNotice] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => setNotice(readNotice()), []);

  useEffect(() => {
    if (status === "ready" && !signedIn) router.replace("/login");
  }, [status, signedIn, router]);

  // The header shows the name and the picture too.
  const changed = useCallback(() => {
    void reload();
    void refresh();
  }, [reload, refresh]);

  if (!data) return <Loading error={signedIn ? error : null} />;
  const { user } = data;

  return (
    <Page>
      <PageHero
        title={
          <span className="flex items-center gap-4">
            <Avatar name={user.username} hue={user.avatarHue} avatarKey={user.avatarKey} size={72} className="ring-4 ring-paper" />
            <span className="min-w-0 break-words">{user.username}</span>
          </span>
        }
        lead={
          <>
            On the pier since {new Date(user.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            {user.role !== "player" ? (
              <Badge tone="sunshine" className="ml-2 bg-paper">
                {user.role}
              </Badge>
            ) : null}
          </>
        }
        aside={
          <HeroCard label="Balance">
            <Chips credits={user.balance} />
          </HeroCard>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex gap-2" aria-label="Your account">
          {Object.entries(TABS).map(([key, { href, label }]) => (
            <Pill key={key} href={href} current={key === tab}>
              {label}
            </Pill>
          ))}
        </nav>
        <Button
          variant="ghost"
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST" }).catch(() => {});
            // A full load, so nothing of this account stays in memory.
            location.href = "/";
          }}
        >
          Sign out
        </Button>
      </div>

      {notice ? (
        <p
          role="status"
          className={cn(
            "rounded-xl border-2 px-4 py-3 text-sm font-bold text-ink",
            notice.bad ? "border-berry/50 bg-berry-wash" : "border-grass/50 bg-grass-wash",
          )}
        >
          {notice.text}
        </p>
      ) : null}

      {tab === "overview" ? (
        <Overview data={data} />
      ) : tab === "bets" ? (
        <Panel className="p-0">
          <CardTitle>Your last {data.recent.length || ""} bets</CardTitle>
          <Bets bets={data.recent} />
        </Panel>
      ) : (
        <AccountSettings user={user} onChange={changed} />
      )}
    </Page>
  );
}

function Overview({ data: { user, recent } }: { data: ProfileData }) {
  const net = user.totalWon - user.totalWagered;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Wagered" value={<Chips credits={user.totalWagered} compact />} />
        <Stat label="Won back" value={<Chips credits={user.totalWon} compact />} />
        <Stat
          label={net >= 0 ? "You're up" : "You're down"}
          value={
            <span className={net >= 0 ? "text-grass-deep" : "text-berry-deep"}>
              <Chips credits={Math.abs(net)} compact />
            </span>
          }
        />
        <Stat label="Bets" value={user.betCount.toLocaleString()} />
        <Stat label="Best multiplier" value={`${user.biggestMultiplier.toFixed(2)}×`} />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Panel className="p-5">
          <LevelPanel totalWagered={user.totalWagered} levelOverride={user.levelOverride} />
        </Panel>
        <Panel className="p-0">
          <CardTitle
            aside={
              <Link href="/me/bets" className="text-sm font-bold text-sea-deep hover:underline">
                See more
              </Link>
            }
          >
            Latest bets
          </CardTitle>
          <Bets bets={recent.slice(0, 7)} />
        </Panel>
      </div>
    </>
  );
}

function Bets({ bets }: { bets: ProfileData["recent"] }) {
  if (bets.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-ink-soft">
        No bets yet.{" "}
        <Link href="/games" className="font-bold text-sea-deep hover:underline">
          Pick a game
        </Link>
      </p>
    );
  }
  return bets.map((bet) => (
    <div key={bet.id} className="flex items-center gap-3 border-b border-line/60 px-4 py-3 last:border-0">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-coral-wash">
        <Icon name={GAMES_BY_KEY[bet.game]?.icon ?? "dice"} size={18} className="text-coral-deep" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-ink">{GAMES_BY_KEY[bet.game]?.name ?? bet.game}</p>
        <p className="text-xs text-ink-faint">
          <Chips credits={bet.stake} compact /> bet, {timeAgo(bet.createdAt)}
        </p>
      </div>
      <Multiplier value={bet.multiplier} className="text-sm" />
      <Chips
        credits={bet.profit}
        showSign
        compact
        className={cn("w-20 justify-end text-sm", bet.profit > 0 ? "text-grass-deep" : "text-ink-soft")}
      />
    </div>
  ));
}
