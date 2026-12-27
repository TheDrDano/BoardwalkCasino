import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserSessions } from "@/db/schema";

/**
 * "Somebody is actually here."
 *
 * ============================================================================
 * THIS IS THE ONLY THING THAT CAN TELL READING FROM AN EMPTY CHAIR.
 * ============================================================================
 *
 * Every other signal in this system says a tab is open, which an abandoned tab
 * says forever. The overlay the router injects reports only real input — key,
 * click, scroll, touch — so this column is presence rather than existence, and
 * the meter uses it to stop charging for a browser nobody is at.
 *
 * It can only ever push the timer FORWARD on a session that is already live, so
 * the worst a forged call could do is keep a session alive that its own player
 * had walked away from — and it costs that player tokens, which is not a thing
 * anybody has an incentive to forge.
 */
export async function POST(request: Request) {
  if (!routerAuthorised(request)) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  let payload: { slot?: unknown };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ ok: false });
  }

  const slot = typeof payload.slot === "string" && /^\d{6}$/.test(payload.slot) ? payload.slot : null;
  if (!slot) return NextResponse.json({ ok: false });

  await db
    .update(browserSessions)
    .set({ lastActiveAt: new Date() })
    .where(
      and(
        eq(browserSessions.slot, slot),
        isNull(browserSessions.revokedAt),
        gt(browserSessions.expiresAt, sql`now()`),
      ),
    );

  return NextResponse.json({ ok: true });
}
