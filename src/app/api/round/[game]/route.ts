import { NextResponse } from "next/server";

import { apiError, readJson } from "@/app/api/_lib";
import { requireUser } from "@/server/auth";
import { actOnRound, openRound, startRound } from "@/server/play";

export const dynamic = "force-dynamic";

/**
 * The multi-request games: blackjack, mines, hi-lo, video poker, war, coin flip.
 *
 *   GET    → the round this player left open, if any
 *   POST   → start a round      { stake, input }
 *   PATCH  → act on the round   { action, ... }
 *
 * GET is what makes a reload safe. A player who closes the tab mid-blackjack
 * has chips committed to a hand; without a way to pick it up again those chips
 * are simply gone, and the only recovery is an operator adjustment.
 */

export async function GET(_request: Request, context: { params: Promise<{ game: string }> }) {
  try {
    const { game } = await context.params;
    const user = await requireUser();
    const round = await openRound(user, game);

    return NextResponse.json(round ?? { open: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request, context: { params: Promise<{ game: string }> }) {
  try {
    const { game } = await context.params;
    const user = await requireUser();
    const body = (await readJson(request)) as { stake?: unknown; input?: unknown };

    const result = await startRound(user, game, Math.floor(Number(body.stake)), body.input ?? {});

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ game: string }> }) {
  try {
    const { game } = await context.params;
    const user = await requireUser();
    const body = await readJson(request);

    const result = await actOnRound(user, game, body);

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
