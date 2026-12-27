import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { signOut } from "@/app/actions";
import { Icon } from "@/components/icons";
import { AccountSettings, DeleteAccount } from "@/components/account-settings";
import { LevelPanel } from "@/components/level-badge";
import { SeedControls } from "@/components/seed-controls";
import { Avatar, Badge, Chips, Multiplier, Panel, Stat } from "@/components/ui";
import { db } from "@/db";
import { bets } from "@/db/schema";
import { currentUser } from "@/server/auth";
import { activeSeedPair } from "@/server/wallet";
import { GAMES_BY_KEY } from "@/lib/games";
import { DAILY_BONUS_CEILING } from "@shared/chips.mjs";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Your account" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  const [pair, recent] = await Promise.all([
    activeSeedPair(user.id),
    db
      .select()
      .from(bets)
      .where(eq(bets.userId, user.id))
      .orderBy(desc(bets.createdAt))
      .limit(40),
  ]);

  const net = user.totalWon - user.totalWagered;

  return (
    <div className="mx-auto max-w-5xl px-3 py-6 sm:px-5">
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar
          name={user.displayName}
          hue={user.avatarHue}
          avatarKey={user.avatarKey}
          size={56}
        />
        <div className="flex-1">
          <h1 className="text-2xl font-black text-ink">{user.displayName}</h1>
          <p className="text-xs text-ink-faint">
            Joined {user.createdAt.toLocaleDateString()}
            {user.role !== "player" ? (
              <>
                {" · "}
                <Badge tone="sunshine">{user.role}</Badge>
              </>
            ) : null}
          </p>
        </div>
        <form action={signOut}>
          <button
            type="submit"
            className="rounded-xl border border-line bg-mist px-4 py-2 text-sm font-bold text-ink-soft transition-colors hover:border-line-strong hover:text-ink"
          >
            Sign out
          </button>
        </form>
      </div>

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

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Panel>
            <LevelPanel totalWagered={user.totalWagered} levelOverride={user.levelOverride} />
          </Panel>

          <AccountSettings
            username={user.displayName}
            email={user.email}
            avatarHue={user.avatarHue}
            avatarKey={user.avatarKey}
          />

          <SeedControls
            initial={{
              serverSeedHash: pair.serverSeedHash,
              clientSeed: pair.clientSeed,
              nonce: pair.nonce,
            }}
            bonusEligible={user.balance < DAILY_BONUS_CEILING}
            lastBonusAt={user.lastBonusAt?.toISOString() ?? null}
          />

          {/* Last, and in its own panel — see the comment on the component. */}
          <DeleteAccount username={user.displayName} />
        </div>

        <Panel className="p-0">
          <h2 className="border-b border-line/60 px-4 py-3 text-sm font-black uppercase tracking-wider text-ink-faint">
            Recent bets
          </h2>
          <div className="max-h-[520px] overflow-y-auto">
            {recent.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-faint">
                No bets yet.{" "}
                <Link href="/" className="font-bold text-sea hover:underline">
                  Pick a game
                </Link>
              </p>
            ) : (
              recent.map((bet) => (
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
