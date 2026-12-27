import { NextResponse } from "next/server";

import { apiError, readJson } from "@/app/api/_lib";
import { currentUser, requireUser } from "@/server/auth";
import { cacheStatus, claimCache, openSweepstakes, recentDraws } from "@/server/rewards";
import { CACHE_TIERS, SWEEPSTAKES, TICKET_COST } from "@shared/rewards.mjs";

export const dynamic = "force-dynamic";

/** Everything on the Rewards page: cache status, open draws, recent winners. */
export async function GET() {
  try {
    const user = await currentUser();

    const [draws, recent] = await Promise.all([
      openSweepstakes(user?.id ?? null),
      recentDraws(),
    ]);

    return NextResponse.json(
      {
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
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}

/** Opens the Daily Cache. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const body = (await readJson(request)) as { action?: string };

    if (body.action !== "cache") {
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }

    const result = await claimCache(user);
    // 429 rather than 200-with-ok:false, so a client that ignores the body
    // still cannot render a reward that was not granted.
    return NextResponse.json(result, { status: result.ok ? 200 : 429 });
  } catch (error) {
    return apiError(error);
  }
}
