import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserResets, browserSessions, users } from "@/db/schema";
import { BROWSERS_PAUSED, getFlag } from "@/server/settings";
import { debit, InsufficientFunds } from "@/server/wallet";
import { IDLE_CLOSE_MS, TOKENS_PER_MINUTE } from "@shared/browser-policy.mjs";

/**
 * Resolves `/u/<slot>/<key>/` to a pool member, for the router.
 *
 * ============================================================================
 * THE ROUTER SENDS A DIGEST, NOT THE KEY.
 * ============================================================================
 *
 * `key_hash` is what is stored and what is compared, so the bearer secret never
 * reaches this process, never lands in a query log, and is not recoverable from
 * a database dump. The router hashes it before the request leaves.
 *
 * The lookup is by hash AND slot together: matching on the hash alone would let
 * a key work on any slot, which turns a single leaked key into access to every
 * browser it was ever issued for.
 */
export async function POST(request: Request) {
  if (!routerAuthorised(request)) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  let payload: { slot?: unknown; keyHash?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const slot = typeof payload.slot === "string" ? payload.slot : "";
  const keyHash = typeof payload.keyHash === "string" ? payload.keyHash : "";

  if (!/^\d{6}$/.test(slot) || !/^[0-9a-f]{64}$/.test(keyHash)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  // Paused stops sessions that are already open, not just new ones — the
  // switch exists for the moment something is wrong, and "wait for everyone to
  // finish" is not that.
  if (await getFlag(BROWSERS_PAUSED)) {
    return NextResponse.json({ error: "paused" }, { status: 503 });
  }

  const [session] = await db
    .select({
      id: browserSessions.id,
      userId: browserSessions.userId,
      member: browserSessions.poolMember,
      billedThrough: browserSessions.billedThrough,
      lastActiveAt: browserSessions.lastActiveAt,
      // Banning somebody has to reach a session that is ALREADY open. A ban
      // that waits for them to close the tab is not a ban.
      browserBanned: users.browserBanned,
      banned: users.banned,
    })
    .from(browserSessions)
    .innerJoin(users, eq(users.id, browserSessions.userId))
    .where(
      and(
        eq(browserSessions.slot, slot),
        eq(browserSessions.keyHash, keyHash),
        isNull(browserSessions.revokedAt),
        gt(browserSessions.expiresAt, sql`now()`),
      ),
    )
    .limit(1);

  if (!session) {
    // Deliberately the same response for "no such slot", "wrong key" and
    // "expired": telling them apart is a way to enumerate live slots.
    return NextResponse.json({ error: "no session" }, { status: 404 });
  }

  /* ----------------------------------------------------------------- ban */
  if (session.browserBanned || session.banned) {
    const bannedAt = new Date();

    await db
      .update(browserSessions)
      .set({ revokedAt: bannedAt })
      .where(eq(browserSessions.id, session.id));

    await db
      .insert(browserResets)
      .values({ member: session.member, reason: "banned", action: "close" })
      .onConflictDoUpdate({
        target: browserResets.member,
        set: { requestedAt: bannedAt, reason: "banned", action: "close" },
      });

    return NextResponse.json({ error: "banned" }, { status: 403 });
  }

  /* ---------------------------------------------------------------- idle */
  /**
   * AN UNATTENDED BROWSER STOPS BILLING.
   *
   * The meter cannot tell reading from absence, so this can: the player's own
   * browser reports real input, and a session with none for IDLE_CLOSE_MS is
   * over. It frees the member for somebody else and, more importantly, stops
   * charging for a tab nobody is looking at.
   *
   * A session that has never reported is given the benefit of the doubt — it
   * may simply have just opened.
   */
  const idleSince = session.lastActiveAt ? Date.now() - session.lastActiveAt.getTime() : 0;

  if (idleSince > IDLE_CLOSE_MS) {
    const closedAt = new Date();

    await db
      .update(browserSessions)
      .set({ revokedAt: closedAt })
      .where(eq(browserSessions.id, session.id));

    await db
      .insert(browserResets)
      // 'close', so an abandoned browser stops costing the host as well as the
      // player. It comes back up when somebody is assigned it.
      .values({ member: session.member, reason: "idle", action: "close" })
      .onConflictDoUpdate({
        target: browserResets.member,
        set: { requestedAt: closedAt, reason: "idle", action: "close" },
      });

    return NextResponse.json({ error: "idle" }, { status: 410 });
  }

  /* ------------------------------------------------------------ the meter */
  /**
   * THE LOOKUP IS THE METER TICK, AND THAT IS THE WHOLE BILLING DESIGN.
   *
   * The router asks about a live session every ten seconds while somebody has
   * the browser open. That makes this the one place that reliably knows a
   * session is IN USE — so it is where the rent is charged, rather than in a
   * background job that would keep billing a browser nobody is looking at.
   *
   * Close the tab and the questions stop, so the meter stops. No cron, no
   * cleanup pass, nothing to leave running.
   *
   * Time is charged FORWARD from `billedThrough` in whole minutes. Billing a
   * flat amount per tick instead would mean a slow network or a paused tab
   * changed the price of an hour, which is the sort of thing players notice and
   * are right to complain about.
   */
  const now = new Date();
  const paidTo = session.billedThrough ?? now;
  const owedMs = now.getTime() - paidTo.getTime();

  if (owedMs > 0) {
    const minutes = Math.ceil(owedMs / 60_000);
    const cost = minutes * TOKENS_PER_MINUTE;

    try {
      await db.transaction(async (tx) => {
        // The balance check is in the UPDATE's WHERE clause, inside `debit` —
        // the same discipline as every bet in this product. Checking in
        // JavaScript would let two concurrent ticks both pass.
        await debit(tx, session.userId, cost, "browser", {
          note: `browser rent: ${minutes}m`,
        });

        await tx
          .update(browserSessions)
          .set({
            billedThrough: new Date(paidTo.getTime() + minutes * 60_000),
            tokensSpent: sql`${browserSessions.tokensSpent} + ${cost}`,
            lastSeenAt: now,
          })
          .where(eq(browserSessions.id, session.id));
      });
    } catch (error) {
      if (error instanceof InsufficientFunds) {
        // OUT OF TOKENS ENDS THE SESSION. No debt, no negative balance, and the
        // pool slot goes back. The router turns this into the same "session
        // ended" page as an expired link, which is what it is.
        await db
          .update(browserSessions)
          .set({ revokedAt: now })
          .where(eq(browserSessions.id, session.id));

        // Running out of tokens ends the session, so it leaves nothing behind
        // either — the same guarantee as closing it deliberately.
        await db
          .insert(browserResets)
          .values({ member: session.member, reason: "out of tokens", action: "close" })
          .onConflictDoUpdate({
            target: browserResets.member,
            set: { requestedAt: now, reason: "out of tokens", action: "close" },
          });

        return NextResponse.json({ error: "out of tokens" }, { status: 402 });
      }
      throw error;
    }
  } else {
    void db
      .update(browserSessions)
      .set({ lastSeenAt: now })
      .where(eq(browserSessions.id, session.id))
      .catch(() => {});
  }

  return NextResponse.json({ member: session.member, sessionId: session.id });
}
