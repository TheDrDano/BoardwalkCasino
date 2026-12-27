import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserBlocklist, browserSearches, browserSessions } from "@/db/schema";
import { checkSearch, MAX_SEARCH_LENGTH } from "@shared/browser-policy.mjs";

/**
 * The search watchdog: log it, then decide whether it is allowed.
 *
 * ============================================================================
 * EVERY SEARCH LANDS HERE BECAUSE THE BROWSERS POINT THEIR SEARCH BOX AT US.
 * ============================================================================
 *
 * Each browser's Chromium policy sets its default search provider to the
 * router's `/search`, so typing into the address bar makes a plain request to
 * our own service. That is what makes the searches visible: nothing is
 * decrypted, no certificate is installed, and the browser's https traffic stays
 * a tunnel this system cannot read.
 *
 * The honest limit of that: a person who navigates to a search engine's page
 * and types into ITS box is not caught here. Reading that would require
 * intercepting TLS — installing a root certificate in every browser and being
 * able to see everything typed into them, passwords included. Logging searches
 * is a house rule; reading everything is a different thing, and the gap between
 * them is deliberate.
 *
 * THE ROW IS WRITTEN EITHER WAY. A refused search is the one an operator most
 * wants to see, so it is recorded before the refusal is returned.
 */

/**
 * Operator patterns, cached briefly.
 *
 * Every search hits this route, and a query per keystroke-completed-search
 * against a table that changes a few times a month is a waste. Short enough
 * that a block added in the panel takes effect while the operator is still
 * looking at the screen.
 */
let cached: { at: number; rows: Array<{ pattern: string; reason?: string }> } | null = null;
const CACHE_MS = 30_000;

async function operatorPatterns() {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.rows;

  const rows = await db
    .select({ pattern: browserBlocklist.pattern, reason: browserBlocklist.reason })
    .from(browserBlocklist)
    .where(eq(browserBlocklist.kind, "search"));

  // `reason` is nullable in the table but optional in the shared checker, and
  // null is not undefined as far as TypeScript is concerned.
  const shaped = rows.map((row) => ({ pattern: row.pattern, reason: row.reason ?? undefined }));
  cached = { at: Date.now(), rows: shaped };
  return shaped;
}

export async function POST(request: Request) {
  if (!routerAuthorised(request)) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  let payload: { member?: unknown; term?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const term = String(payload.term ?? "").slice(0, MAX_SEARCH_LENGTH).trim();

  // The proxy identifies a browser by the container the request came FROM, not
  // by anything the browser said about itself. A page cannot lie about which
  // socket it arrived on.
  const member = typeof payload.member === "string" ? payload.member.slice(0, 100) : null;

  if (!term) return NextResponse.json({ refused: null });

  // Whose browser is it? Best-effort: a search made while no session is live
  // is still worth recording, just without attribution.
  let sessionId: string | null = null;
  let userId: string | null = null;
  let slot: string | null = null;

  if (member) {
    const [session] = await db
      .select({
        id: browserSessions.id,
        userId: browserSessions.userId,
        slot: browserSessions.slot,
      })
      .from(browserSessions)
      .where(
        and(
          eq(browserSessions.poolMember, member),
          isNull(browserSessions.revokedAt),
          gt(browserSessions.expiresAt, sql`now()`),
        ),
      )
      .limit(1);

    if (session) {
      sessionId = session.id;
      userId = session.userId;
      slot = session.slot;
    }
  }

  const refused = checkSearch(term, await operatorPatterns());

  await db.insert(browserSearches).values({ sessionId, userId, slot, term, refused });

  return NextResponse.json({ refused });
}
