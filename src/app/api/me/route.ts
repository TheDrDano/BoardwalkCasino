import { desc, eq } from "drizzle-orm";

import { readJson, route } from "@/app/api/_lib";
import { db } from "@/db";
import { bets, seedPairs } from "@/db/schema";
import { AuthError, requireUser } from "@/server/auth";
import { activeSeedPair, claimDailyBonus, rotateSeedPair } from "@/server/wallet";
import { DAILY_BONUS_CEILING } from "@shared/chips.mjs";

export const dynamic = "force-dynamic";

/** Everything on the profile page. */
export const GET = route(async () => {
  const user = await requireUser();
  const [pair, recent] = await Promise.all([
    activeSeedPair(user.id),
    db
      .select({
        id: bets.id,
        game: bets.game,
        stake: bets.stake,
        multiplier: bets.multiplier,
        profit: bets.profit,
        nonce: bets.nonce,
        createdAt: bets.createdAt,
      })
      .from(bets)
      .where(eq(bets.userId, user.id))
      .orderBy(desc(bets.createdAt))
      .limit(40),
  ]);

  return {
    user: {
      username: user.displayName,
      email: user.email,
      role: user.role,
      balance: user.balance,
      avatarHue: user.avatarHue,
      avatarKey: user.avatarKey,
      totalWagered: user.totalWagered,
      totalWon: user.totalWon,
      levelOverride: user.levelOverride,
      betCount: user.betCount,
      biggestMultiplier: user.biggestMultiplier,
      createdAt: user.createdAt,
      hasPassword: user.passwordHash !== null,
      hasGoogle: user.googleSub !== null,
    },
    // Never the active seed, only its hash. With the seed a player could work out every result
    // before betting on it.
    fairness: {
      serverSeedHash: pair.serverSeedHash,
      clientSeed: pair.clientSeed,
      nonce: pair.nonce,
    },
    bonus: { eligible: user.balance < DAILY_BONUS_CEILING, lastClaimedAt: user.lastBonusAt },
    recent,
  };
});

/** Claims the daily bonus, or rotates the seed pair. */
export const POST = route(async (request) => {
  const user = await requireUser();
  const body = (await readJson(request)) as { action?: string; clientSeed?: string };

  if (body.action === "bonus") return claimDailyBonus(user);

  if (body.action === "rotate-seed") {
    // Reveals the outgoing seed next to the new commitment, so the player can check everything
    // they just played.
    const outgoing = await activeSeedPair(user.id);
    const created = await rotateSeedPair(user.id, body.clientSeed);
    const [revealed] = await db.select().from(seedPairs).where(eq(seedPairs.id, outgoing.id)).limit(1);

    return {
      revealed: {
        serverSeed: revealed.serverSeed,
        serverSeedHash: revealed.serverSeedHash,
        clientSeed: revealed.clientSeed,
        nonce: revealed.nonce,
      },
      active: {
        serverSeedHash: created.serverSeedHash,
        clientSeed: created.clientSeed,
        nonce: created.nonce,
      },
    };
  }

  throw new AuthError("Unknown action.", 400);
});
