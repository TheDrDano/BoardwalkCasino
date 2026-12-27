import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";

import { apiError, readJson } from "@/app/api/_lib";
import { db } from "@/db";
import { bets, seedPairs } from "@/db/schema";
import { requireUser } from "@/server/auth";
import { activeSeedPair, claimDailyBonus, rotateSeedPair } from "@/server/wallet";
import { DAILY_BONUS_CEILING } from "@shared/chips.mjs";

export const dynamic = "force-dynamic";

/** The player's own state: balance, seeds, recent bets. */
export async function GET() {
  try {
    const user = await requireUser();
    const pair = await activeSeedPair(user.id);

    const recent = await db
      .select({
        id: bets.id,
        game: bets.game,
        stake: bets.stake,
        multiplier: bets.multiplier,
        payout: bets.payout,
        profit: bets.profit,
        nonce: bets.nonce,
        createdAt: bets.createdAt,
      })
      .from(bets)
      .where(eq(bets.userId, user.id))
      .orderBy(desc(bets.createdAt))
      .limit(50);

    return NextResponse.json(
      {
        user: {
          id: user.id,
          username: user.displayName,
          role: user.role,
          balance: user.balance,
          avatarHue: user.avatarHue,
          totalWagered: user.totalWagered,
          totalWon: user.totalWon,
          betCount: user.betCount,
          biggestWin: user.biggestWin,
          biggestMultiplier: user.biggestMultiplier,
        },
        // THE ACTIVE SEED IS NEVER INCLUDED — only its hash. Sending it would
        // let the player compute every result before betting on it.
        fairness: {
          serverSeedHash: pair.serverSeedHash,
          clientSeed: pair.clientSeed,
          nonce: pair.nonce,
        },
        bonus: {
          eligible: user.balance < DAILY_BONUS_CEILING,
          lastClaimedAt: user.lastBonusAt,
        },
        recent,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

/** Claims the daily bonus, or rotates the seed pair. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = (await readJson(request)) as { action?: string; clientSeed?: string };

    if (body.action === "bonus") {
      const result = await claimDailyBonus(user);
      return NextResponse.json(result, { status: result.ok ? 200 : 429 });
    }

    if (body.action === "rotate-seed") {
      // Reveals the OUTGOING seed alongside the new commitment, so the player
      // can immediately verify everything they just played.
      const [outgoing] = await db
        .select()
        .from(seedPairs)
        .where(eq(seedPairs.id, (await activeSeedPair(user.id)).id))
        .limit(1);

      const created = await rotateSeedPair(user.id, body.clientSeed);

      return NextResponse.json({
        revealed: outgoing
          ? {
              serverSeed: outgoing.serverSeed,
              serverSeedHash: outgoing.serverSeedHash,
              clientSeed: outgoing.clientSeed,
              nonce: outgoing.nonce,
            }
          : null,
        active: {
          serverSeedHash: created.serverSeedHash,
          clientSeed: created.clientSeed,
          nonce: created.nonce,
        },
      });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    return apiError(error);
  }
}
