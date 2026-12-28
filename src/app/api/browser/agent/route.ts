import { and, desc, eq, gt, isNull, ne, or, lte, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserSessions } from "@/db/schema";
import { savedBrowserOf, sweepSavedBrowsers } from "@/server/saved-browsers";
import { IDLE_CLOSE_MS } from "@shared/browser-policy.mjs";

const SESSION = /^[0-9a-f-]{36}$/;

/**
 * "This is whose browser I am. Is that still right?"
 *
 * Every container asks this every few seconds. The answer is whose it should be. If those two
 * differ, the container saves what it has, empties itself and loads the right one. So nothing
 * has to be sent to it, and nothing is lost when a message is: it simply asks again.
 *
 * `member` is the container the question came from, which the filter reads off the connection.
 * `held` is the session whose browser is in it, or empty.
 */
export async function POST(request: Request) {
  if (!routerAuthorised(request)) return NextResponse.json({ error: "unauthorised" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { member?: unknown; held?: unknown };
  const member = typeof body.member === "string" ? body.member.slice(0, 100) : "";
  const held = typeof body.held === "string" && SESSION.test(body.held) ? body.held : null;
  if (!member) return NextResponse.json({ error: "bad request" }, { status: 400 });

  // Someone who closes the tab doesn't tell anybody. The questions about their session just
  // stop, so after a while the browser goes back to the others.
  const live = and(
    eq(browserSessions.poolMember, member),
    isNull(browserSessions.revokedAt),
    gt(browserSessions.expiresAt, sql`now()`),
  );
  const left = sql`coalesce(${browserSessions.lastSeenAt}, ${browserSessions.createdAt}) < now() - ${IDLE_CLOSE_MS} * interval '1 millisecond'`;
  await db.update(browserSessions).set({ revokedAt: new Date() }).where(and(live, left));

  // Whatever ended and isn't in there anymore is over and done with.
  await db
    .update(browserSessions)
    .set({ settledAt: new Date() })
    .where(
      and(
        eq(browserSessions.poolMember, member),
        isNull(browserSessions.settledAt),
        or(sql`${browserSessions.revokedAt} is not null`, lte(browserSessions.expiresAt, sql`now()`)),
        held ? ne(browserSessions.id, held) : undefined,
      ),
    );

  const [session] = await db
    .select({ id: browserSessions.id, readyAt: browserSessions.readyAt })
    .from(browserSessions)
    .where(live)
    .orderBy(desc(browserSessions.createdAt))
    .limit(1);

  if (session && session.id === held && !session.readyAt) {
    // The first minute starts when there's something to look at.
    await db
      .update(browserSessions)
      .set({
        readyAt: new Date(),
        billedThrough: sql`greatest(${browserSessions.billedThrough}, now() + interval '1 minute')`,
      })
      .where(eq(browserSessions.id, session.id));
  }

  void sweepSavedBrowsers().catch((error) => console.error("[browser] could not tidy up:", error));

  return NextResponse.json({
    session: session?.id ?? null,
    save: held !== null && held !== session?.id && (await wantsSaving(member, held)),
  });
}

async function wantsSaving(member: string, held: string) {
  const [ended] = await db
    .select({ userId: browserSessions.userId })
    .from(browserSessions)
    .where(and(eq(browserSessions.id, held), eq(browserSessions.poolMember, member)))
    .limit(1);
  return ended ? (await savedBrowserOf(ended.userId)).keep : false;
}
