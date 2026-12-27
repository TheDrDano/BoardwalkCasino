import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { browserResets, browserSessions } from "@/db/schema";

/**
 * Ends browser sessions and closes the browsers behind them: one player's, one session, or all.
 *
 * Ending only the session would leave whatever was on screen running for the next person.
 */
async function close(where: ReturnType<typeof eq> | undefined, reason: string) {
  const ended = await db
    .update(browserSessions)
    .set({ revokedAt: new Date() })
    .where(and(where, isNull(browserSessions.revokedAt)))
    .returning({
      member: browserSessions.poolMember,
      slot: browserSessions.slot,
      userId: browserSessions.userId,
    });

  for (const { member } of ended) {
    await db
      .insert(browserResets)
      .values({ member, reason, action: "close" })
      .onConflictDoUpdate({
        target: browserResets.member,
        set: { requestedAt: new Date(), reason, action: "close" },
      });
  }
  return ended;
}

export const closeBrowsersOf = (userId: string, reason: string) =>
  close(eq(browserSessions.userId, userId), reason);

export const closeBrowserSession = async (id: string, reason: string) =>
  (await close(eq(browserSessions.id, id), reason)).at(0);

export const closeAllBrowsers = (reason: string) => close(undefined, reason);
