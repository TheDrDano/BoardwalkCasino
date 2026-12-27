import { readJson, route } from "@/app/api/_lib";
import { AuthError, currentUser, requireUser } from "@/server/auth";
import { cacheStatus, claimCache, openSweepstakes, recentDraws } from "@/server/rewards";
import { CACHE_TIERS, SWEEPSTAKES, TICKET_COST } from "@shared/rewards.mjs";

export const dynamic = "force-dynamic";

/** Everything on the Rewards page: cache status, open draws, recent winners. */
export const GET = route(async () => {
  const user = await currentUser();
  const [draws, recent] = await Promise.all([openSweepstakes(user?.id ?? null), recentDraws()]);

  return {
    signedIn: Boolean(user),
    cache: user ? cacheStatus(user) : null,
    // The tier table is public: a reward you cannot see the odds of is not
    // a reward, it is a surprise. Same reasoning as printing the house edge
    // on every game tile.
    tiers: CACHE_TIERS.map((tier) => ({
      key: tier.key,
      label: tier.label,
      tokens: tier.tokens,
      chance: tier.weight / 10,
    })),
    sweepstakes: draws,
    recent,
    ticketCost: TICKET_COST,
    pools: Object.fromEntries(
      Object.entries(SWEEPSTAKES).map(([kind, config]) => [
        kind,
        { label: config.label, prizePool: config.prizePool, places: config.splits.length },
      ]),
    ),
  };
});

/** Opens the Daily Cache. */
export const POST = route(async (request) => {
  const user = await requireUser();
  const body = (await readJson(request)) as { action?: string };
  if (body.action !== "cache") throw new AuthError("Unknown action.", 400);
  return claimCache(user);
});
