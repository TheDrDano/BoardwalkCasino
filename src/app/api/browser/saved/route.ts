import { Readable } from "node:stream";
import type { ReadableStream as NodeStream } from "node:stream/web";

import { and, eq, gt, ne, sql } from "drizzle-orm";
import { NextResponse } from "next/server";

import { routerAuthorised } from "@/app/api/browser/_auth";
import { db } from "@/db";
import { browserSessions } from "@/db/schema";
import { loadBrowser, saveBrowser, savedBrowserOf, TooLarge } from "@/server/saved-browsers";

/**
 * A container brings a player's browser, or comes to get it.
 *
 * Which player isn't up to the container. It can only name a session, and that has to be one that
 * was given to that same container. The filter says which one that is, from the connection.
 */
async function sessionFor(request: Request) {
  const member = request.headers.get("x-browser-member") ?? "";
  const id = request.headers.get("x-browser-session") ?? "";
  if (!routerAuthorised(request) || !member || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const [session] = await db
    .select()
    .from(browserSessions)
    .where(and(eq(browserSessions.id, id), eq(browserSessions.poolMember, member)))
    .limit(1);
  return session ?? null;
}

const answer = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Only while they're renting this one. */
export async function GET(request: Request) {
  const session = await sessionFor(request);
  if (!session || session.revokedAt || session.expiresAt < new Date()) return answer(404, "no session");

  const saved = await loadBrowser(session.userId);
  if (!saved) return new Response(null, { status: 204 });
  return new Response(Readable.toWeb(saved.stream) as ReadableStream, {
    headers: { "Content-Type": "application/octet-stream", "Content-Length": String(saved.bytes) },
  });
}

/** Only once, right after it ended. */
export async function PUT(request: Request) {
  const session = await sessionFor(request);
  if (!session || session.settledAt || !request.body) return answer(404, "no session");
  if (!session.revokedAt && session.expiresAt > new Date()) return answer(409, "still open");
  if (!(await savedBrowserOf(session.userId)).keep) return answer(409, "not kept");

  // They have a newer one already, which will be saved itself. This one would undo that.
  const [newer] = await db
    .select({ id: browserSessions.id })
    .from(browserSessions)
    .where(
      and(
        eq(browserSessions.userId, session.userId),
        // The database is more precise than a Date, so a session is newer than itself.
        ne(browserSessions.id, session.id),
        gt(browserSessions.createdAt, session.createdAt),
        sql`${browserSessions.readyAt} is not null`,
      ),
    )
    .limit(1);
  if (newer) return answer(409, "a newer one exists");

  try {
    await saveBrowser(session.userId, Readable.fromWeb(request.body as NodeStream));
  } catch (error) {
    if (error instanceof TooLarge) return answer(413, "too large");
    console.error("[browser] could not save one:", error);
    return answer(500, "not saved");
  }
  return NextResponse.json({ ok: true });
}
