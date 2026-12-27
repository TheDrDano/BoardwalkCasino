import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserResets, browserSessions } from "@/db/schema";
import { IDLE_CLOSE_MS } from "@shared/browser-policy.mjs";

/**
 * "Does this browser need wiping?"
 *
 * ============================================================================
 * TAKING THE ANSWER CONSUMES IT. THAT IS DELIBERATE.
 * ============================================================================
 *
 * The agent inside a browser container polls this through the proxy. A `true`
 * deletes the row in the same statement that reads it, so two polls cannot both
 * be told to wipe and a wipe cannot be repeated forever.
 *
 * It is claimed BEFORE the wipe happens rather than after, which is the safer
 * way round here: if the container dies mid-wipe, the profile is already
 * destroyed — a half-wiped profile is a clean browser with some junk in it,
 * whereas a lost row would leave somebody's logins sitting there for the next
 * session. Losing the flag must never be the failure mode.
 */
export async function POST(request: Request) {
  if (!routerAuthorised(request)) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  let payload: { member?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const member = typeof payload.member === "string" ? payload.member.slice(0, 100) : "";
  if (!member) return NextResponse.json({ reset: false });

  // Someone who closes the tab doesn't tell anybody. The questions about their session just
  // stop, so after a while the browser goes back to the others.
  const mine = and(
    eq(browserSessions.poolMember, member),
    isNull(browserSessions.revokedAt),
    gt(browserSessions.expiresAt, sql`now()`),
  );
  const left = sql`coalesce(${browserSessions.lastSeenAt}, ${browserSessions.createdAt}) < now() - ${IDLE_CLOSE_MS} * interval '1 millisecond'`;
  await db.update(browserSessions).set({ revokedAt: new Date() }).where(and(mine, left));
  const [session] = await db.select({ id: browserSessions.id }).from(browserSessions).where(mine).limit(1);

  const [claimed] = await db
    .delete(browserResets)
    .where(eq(browserResets.member, member))
    .returning({ reason: browserResets.reason, action: browserResets.action });

  if (claimed) {
    console.log(`[browser] ${claimed.action} ${member}: ${claimed.reason ?? "requested"}`);
  }

  return NextResponse.json({
    reset: Boolean(claimed),
    rented: Boolean(session),
    // 'close' leaves the desktop down; 'wipe' brings it back up. See the agent.
    action: claimed?.action ?? "wipe",
    reason: claimed?.reason ?? null,
  });
}
