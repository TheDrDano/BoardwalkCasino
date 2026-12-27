import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";

import { db } from "@/db";

export const dynamic = "force-dynamic";

const startedAt = Date.now();

/**
 * The operator dashboard's data source, and the deepest of the three probes.
 *
 * Publicly reachable but deliberately CONTENTLESS about individuals: counts and
 * totals only, no usernames, no balances, no bets. The numbers here describe
 * the house, and the house's turnover is not a secret from the people playing
 * against it — arguably the opposite.
 */
export async function GET() {
  const checks: Record<string, unknown> = {};

  try {
    const [row] = await db.execute<{
      players: number;
      bets_24h: number;
      wagered_24h: number;
      paid_24h: number;
      open_rounds: number;
    }>(sql`
      select
        (select count(*) from users where not banned)                          as players,
        (select count(*) from bets where created_at > now() - interval '24 hours') as bets_24h,
        (select coalesce(sum(stake), 0) from bets where created_at > now() - interval '24 hours') as wagered_24h,
        (select coalesce(sum(payout), 0) from bets where created_at > now() - interval '24 hours') as paid_24h,
        (select count(*) from active_rounds)                                   as open_rounds
    `);

    const wagered = Number(row.wagered_24h);
    const paid = Number(row.paid_24h);

    checks.database = { ok: true };
    checks.activity = {
      players: Number(row.players),
      bets24h: Number(row.bets_24h),
      wagered24h: wagered,
      paid24h: paid,
      // Gross gaming revenue: what the house kept. Negative means the players
      // are up, which over a short window is normal and over a long one means
      // an engine is mispriced.
      ggr24h: wagered - paid,
      holdPercent: wagered > 0 ? Number((((wagered - paid) / wagered) * 100).toFixed(2)) : 0,
      openRounds: Number(row.open_rounds),
    };
  } catch (error) {
    checks.database = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  const realtimeUrl = process.env.REALTIME_INTERNAL_URL ?? "http://casino-realtime:3031";
  try {
    const response = await fetch(`${realtimeUrl}/health/detailed`, {
      signal: AbortSignal.timeout(2_000),
      cache: "no-store",
    });
    checks.realtime = response.ok ? await response.json() : { ok: false, status: response.status };
  } catch (error) {
    checks.realtime = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  return NextResponse.json(
    {
      status: "ok",
      service: "casino-www",
      version: process.env.APP_VERSION ?? "dev",
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      checks,
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
