import { readJson, route } from "@/app/api/_lib";
import { requireUser } from "@/server/auth";
import { placeInstantBet } from "@/server/play";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ game: string }> };

/**
 * Places a bet on a single-request game.
 *
 * The client sends a stake and what it bets on, and nothing else. The outcome is decided here,
 * from a seed whose hash the player already has. A route that accepted any part of the result
 * would be a route where the result is a suggestion.
 */
export const POST = route<Context>(async (request, context) => {
  const { game } = await context.params;
  const user = await requireUser();
  const body = (await readJson(request)) as { stake?: unknown; input?: unknown };
  return placeInstantBet(user, game, Math.floor(Number(body.stake)), body.input ?? {});
});
