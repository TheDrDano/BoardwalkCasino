import { NextResponse } from "next/server";

import { apiError, readJson } from "@/app/api/_lib";
import { requireUser } from "@/server/auth";
import { placeInstantBet } from "@/server/play";

export const dynamic = "force-dynamic";

/**
 * Places a bet on a single-request game.
 *
 * ============================================================================
 * THE CLIENT SENDS A STAKE AND A SELECTION. NOTHING ELSE. EVER.
 * ============================================================================
 *
 * No result, no multiplier, no roll, no seed. Every one of those is decided
 * server-side from a seed whose hash the player already holds, and the response
 * is what tells the client what happened. A route that accepted any part of the
 * outcome would be a route where the outcome is a suggestion.
 */
export async function POST(request: Request, context: { params: Promise<{ game: string }> }) {
  try {
    const { game } = await context.params;
    const user = await requireUser();
    const body = (await readJson(request)) as { stake?: unknown; input?: unknown };

    const stake = Math.floor(Number(body.stake));

    const result = await placeInstantBet(user, game, stake, body.input ?? {});

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
