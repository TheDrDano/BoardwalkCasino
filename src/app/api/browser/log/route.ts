import { NextResponse } from "next/server";

import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserRequests, browserSessions } from "@/db/schema";

/**
 * Where the browser's proxy writes its watchdog lines.
 *
 * ============================================================================
 * THIS EXISTS SO THE PROXY DOES NOT NEED A DATABASE CONNECTION.
 * ============================================================================
 *
 * `casino-browser-proxy` is the container with internet egress and the one
 * mediating a human-driven browser. Giving it a `DATABASE_URL` so it could
 * INSERT its own rows would put the casino's credentials in the single most
 * exposed process in the stack, to save one HTTP call over an internal network.
 *
 * So it POSTs here in batches and this route — which is inside the app that
 * already owns the database — does the write.
 *
 * NOT REACHABLE FROM OUTSIDE. The Caddyfile 404s `/api/browser*` on both public
 * hostnames, and the token below is checked on every call. Both, because the
 * edge rule and the app check fail independently.
 */

/** One page load is dozens of requests; the proxy batches and this caps it. */
const MAX_ENTRIES = 500;

type Entry = {
  kind?: unknown;
  host?: unknown;
  port?: unknown;
  path?: unknown;
  refused?: unknown;
  member?: unknown;
  at?: unknown;
};

/** Trims and bounds a value that came from outside this process. */
function str(value: unknown, limit: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, limit) : null;
}

export async function POST(request: Request) {
  if (!routerAuthorised(request)) {
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  }

  let payload: { entries?: Entry[] };
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }

  const entries = Array.isArray(payload.entries) ? payload.entries.slice(0, MAX_ENTRIES) : [];
  if (entries.length === 0) return NextResponse.json({ written: 0 });

  // The proxy knows which CONTAINER made a request; an operator thinks in the
  // six digits they handed someone. One query resolves the whole batch, rather
  // than the proxy holding a mapping it would have to keep in step.
  const members = [
    ...new Set(entries.map((entry) => (typeof entry.member === "string" ? entry.member : null))),
  ].filter((value): value is string => Boolean(value));

  const slotOf = new Map<string, string>();

  if (members.length > 0) {
    const live = await db
      .select({ member: browserSessions.poolMember, slot: browserSessions.slot })
      .from(browserSessions)
      .where(
        and(
          inArray(browserSessions.poolMember, members),
          isNull(browserSessions.revokedAt),
          gt(browserSessions.expiresAt, sql`now()`),
        ),
      );

    for (const row of live) slotOf.set(row.member, row.slot);
  }

  const rows = entries
    .map((entry) => {
      const host = str(entry.host, 253);
      if (!host) return null;

      // `at` is the proxy's own clock. Trusted only as far as being parseable —
      // an unparseable one falls back to now rather than failing the batch.
      const at = typeof entry.at === "string" ? new Date(entry.at) : new Date();

      return {
        kind: str(entry.kind, 16) ?? "http",
        host,
        port: Number.isFinite(Number(entry.port)) ? Math.trunc(Number(entry.port)) : 0,
        path: str(entry.path, 2_048),
        refused: str(entry.refused, 200),
        slot: typeof entry.member === "string" ? (slotOf.get(entry.member) ?? null) : null,
        createdAt: Number.isNaN(at.getTime()) ? new Date() : at,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  if (rows.length === 0) return NextResponse.json({ written: 0 });

  await db.insert(browserRequests).values(rows);

  return NextResponse.json({ written: rows.length });
}
