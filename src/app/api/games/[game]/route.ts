import { route } from "@/app/api/_lib";
import { GAMES_BY_KEY } from "@/lib/games";
import { currentUser } from "@/server/auth";
import { gameConfig, openRound, PlayError } from "@/server/play";
import { activeSeedPair } from "@/server/wallet";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ game: string }> };

/** What a game page needs to start: the limits, and the round you left open, if any. */
export const GET = route<Context>(async (_request, context) => {
  const { game } = await context.params;
  const meta = GAMES_BY_KEY[game];
  if (!meta) throw new PlayError("There is no such game.", 404);

  const [config, user] = await Promise.all([gameConfig(game), currentUser()]);
  const round = user && meta.stateful ? await openRound(user, game) : null;
  const pair = user && meta.kind === "solo" ? await activeSeedPair(user.id) : null;

  return {
    config: {
      minBet: config.minBet,
      maxBet: config.maxBet,
      houseEdgeBp: config.houseEdgeBp,
      enabled: config.enabled,
    },
    round: round?.view ?? null,
    // The hash, never the seed itself.
    fairness: pair && {
      serverSeedHash: pair.serverSeedHash,
      clientSeed: pair.clientSeed,
      nonce: pair.nonce,
    },
  };
});
