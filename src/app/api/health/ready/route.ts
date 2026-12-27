import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";

import { db } from "@/db";

export const dynamic = "force-dynamic";

/**
 * Readiness — can this instance actually serve a bet right now?
 *
 * DO NOT POINT A CONTAINER HEALTHCHECK AT THIS. It reports on dependencies, so
 * a restart triggered by it kills a healthy process because something else is
 * unwell. Use it for deploy gates, dashboards and the operator panel; use
 * /api/health for anything that can restart the container.
 */
export async function GET() {
  const checks: Record<string, { ok: boolean; latencyMs?: number; error?: string }> = {};

  const started = Date.now();
  try {
    await db.execute(sql`select 1`);
    checks.database = { ok: true, latencyMs: Date.now() - started };
  } catch (error) {
    checks.database = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  // The realtime service is a SEPARATE container. It being down means the live
  // games are unavailable while the sixteen solo games keep working perfectly,
  // so it is reported as a component rather than folded into a single verdict.
  const realtimeUrl = process.env.REALTIME_INTERNAL_URL ?? "http://casino-realtime:3031";
  const realtimeStarted = Date.now();
  try {
    const response = await fetch(`${realtimeUrl}/health`, {
      signal: AbortSignal.timeout(2_000),
      cache: "no-store",
    });
    checks.realtime = { ok: response.ok, latencyMs: Date.now() - realtimeStarted };
  } catch (error) {
    checks.realtime = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  // Only the database makes this instance unready. Losing the realtime service
  // degrades the product; it does not stop it serving.
  const ready = checks.database.ok;

  return NextResponse.json(
    { status: ready ? "ready" : "degraded", checks, time: new Date().toISOString() },
    { status: ready ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
