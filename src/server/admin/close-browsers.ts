import "server-only";

import { and, eq, isNull } from "drizzle-orm";

import { db } from "@/db";
import { browserSessions } from "@/db/schema";

/**
 * Ends browser sessions: one player's, one session, or all.
 *
 * That's all there is to it. The container behind each one notices by itself that it isn't
 * theirs anymore, and empties itself. See app/api/browser/agent.
 */
const close = (where: ReturnType<typeof eq> | undefined) =>
  db
    .update(browserSessions)
    .set({ revokedAt: new Date() })
    .where(and(where, isNull(browserSessions.revokedAt)))
    .returning({ slot: browserSessions.slot, userId: browserSessions.userId });

export const closeBrowsersOf = (userId: string) => close(eq(browserSessions.userId, userId));

export const closeBrowserSession = async (id: string) => (await close(eq(browserSessions.id, id))).at(0);

export const closeAllBrowsers = () => close(undefined);
