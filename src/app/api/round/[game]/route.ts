import { readJson, route } from "@/app/api/_lib";
import { requireUser } from "@/server/auth";
import { actOnRound, startRound } from "@/server/play";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ game: string }> };

/** Games that take several requests: POST deals, PATCH plays a move. */
export const POST = route<Context>(async (request, context) => {
  const { game } = await context.params;
  const user = await requireUser();
  const body = (await readJson(request)) as { stake?: unknown; input?: unknown };
  return startRound(user, game, Math.floor(Number(body.stake)), body.input ?? {});
});

export const PATCH = route<Context>(async (request, context) => {
  const { game } = await context.params;
  const user = await requireUser();
  return actOnRound(user, game, await readJson(request));
});
