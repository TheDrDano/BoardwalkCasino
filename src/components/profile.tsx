"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { AccountSettings, DeleteAccount } from "@/components/account-settings";
import { Icon } from "@/components/icons";
import { LevelPanel } from "@/components/level-badge";
import { SeedControls } from "@/components/seed-controls";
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
    return { text: "You're in, with 5,000 tokens. Pick your own username below." };
  }
  if (params.get("google") === "connected") {
    return { text: "Google is connected. You can sign in with it from now on." };
  }
  return null;
}

export function Profile() {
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
  const net = user.totalWon - user.totalWagered;

  return (
    <div className="mx-auto max-w-5xl px-3 py-6 sm:px-5">
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar
          name={user.username}
          hue={user.avatarHue}
          avatarKey={user.avatarKey}
          size={56}
        />
        <div className="flex-1">
          <h1 className="text-2xl font-black text-ink">{user.username}</h1>
          <p className="text-xs text-ink-faint">
            Joined {new Date(user.createdAt).toLocaleDateString()}
            {user.role !== "player" ? (
              <>
                {" · "}
                <Badge tone="sunshine">{user.role}</Badge>
              </>
            ) : null}
          </p>
        </div>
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
            "mb-6 rounded-xl border-2 px-4 py-3 text-sm font-bold text-ink",
            notice.bad ? "border-berry/50 bg-berry-wash" : "border-grass/50 bg-grass-wash",
          )}
        >
          {notice.text}
        </p>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Balance" value={<Chips credits={user.balance} compact />} />
        <Stat label="Wagered" value={<Chips credits={user.totalWagered} compact />} />
        <Stat label="Won" value={<Chips credits={user.totalWon} compact />} />
        <Stat
          label="Net"
          value={
            <span className={net >= 0 ? "text-grass" : "text-berry"}>
              <Chips credits={net} showSign compact />
            </span>
          }
        />
        <Stat label="Bets" value={user.betCount.toLocaleString()} />
        <Stat label="Best multi" value={`${user.biggestMultiplier.toFixed(2)}×`} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Panel>
            <LevelPanel totalWagered={user.totalWagered} levelOverride={user.levelOverride} />
          </Panel>

          <AccountSettings user={user} onChange={changed} />

          <SeedControls
            initial={data.fairness}
            bonusEligible={data.bonus.eligible}
            lastBonusAt={data.bonus.lastClaimedAt}
          />

          {/* Last, and in its own panel — see the comment on the component. */}
          <DeleteAccount username={user.username} hasPassword={user.hasPassword} />
        </div>

        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-ink-faint">
            Recent bets
          </h2>
          <div className="max-h-[520px] overflow-y-auto">
            {data.recent.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-faint">
                No bets yet.{" "}
                <Link href="/" className="font-bold text-sea hover:underline">
                  Pick a game
                </Link>
              </p>
            ) : (
              data.recent.map((bet) => (
                <div
                  key={bet.id}
                  className="flex items-center gap-3 border-b border-line/30 px-4 py-2.5 last:border-0"
                >
                  <Icon name={GAMES_BY_KEY[bet.game]?.icon ?? "dice"} size={18} className="text-coral" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-ink-soft">
                      {GAMES_BY_KEY[bet.game]?.name ?? bet.game}
                    </p>
                    <p className="text-[10px] text-ink-faint">
                      {timeAgo(bet.createdAt)}
                      {bet.nonce !== null ? ` · nonce ${bet.nonce}` : ""}
                    </p>
                  </div>
                  <Chips credits={bet.stake} compact className="text-xs text-ink-faint" />
                  <Multiplier value={bet.multiplier} className="w-16 text-right text-xs" />
                  <Chips
                    credits={bet.profit}
                    showSign
                    compact
                    className={`w-20 text-right text-xs ${bet.profit > 0 ? "text-grass" : "text-ink-faint"}`}
                  />
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
