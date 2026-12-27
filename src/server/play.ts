import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { activeRounds, bets, gameConfigs, seedPairs, users, type User } from "@/db/schema";
import { applyMultiplier } from "@shared/chips.mjs";
import { createRng } from "./games/types";
import type { RoundView, StatefulStep } from "./games/types";
import { getInstantEngine, getStatefulEngine } from "./games/registry";
import { activeSeedPair, credit, debit, reserveNonce, type Tx } from "./wallet";

/**
 * The bet lifecycle.
 *
 * ============================================================================
 * ONE PLACE THAT STAKES CHIPS, ONE PLACE THAT PAYS THEM OUT.
 * ============================================================================
 *
 * Sixteen games, one settlement path. Every engine is pure (see games/types.ts)
 * and this file is what turns "the engine says 2.4x" into a debit, a credit, a
 * bet row, two ledger rows and an updated set of lifetime counters — all inside
 * one database transaction, so a crash halfway through leaves no half-settled
 * bet behind.
 *
 * A game that settled itself would be a seventeenth implementation of these
 * rules, and the first one to disagree with the ledger would do it silently.
 */

export class PlayError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
    this.name = "PlayError";
  }
}

/* -------------------------------------------------------------------------- */
/* Rate limiting                                                               */
/* -------------------------------------------------------------------------- */

/**
 * A token bucket per player.
 *
 * ============================================================================
 * THE ANIMATIONS ARE NOT THE RATE LIMIT. THIS IS.
 * ============================================================================
 *
 * The lever pulls, reel spins and deal animations make betting feel deliberate
 * and stop an ordinary player from double-firing a bet — but they are client
 * code, and anyone can `fetch('/api/play/dice')` in a loop. Without a server
 * limit that is a few thousand bets a second: it distorts every leaderboard, it
 * makes the ledger enormous, and it is the cheapest possible denial of service
 * against our own Postgres.
 *
 * BURST OF 8, REFILLING AT 4/SECOND. Deliberately generous — a fast player on
 * dice or limbo genuinely does bet two or three times a second, and a limit
 * they can hit by playing normally is a bug. The point is to stop scripts, not
 * enthusiasm.
 *
 * In memory, so it is per-container and resets on deploy. That is the right
 * trade here: the failure it prevents is abuse, not fraud (nothing can be won
 * that the wallet would not have allowed anyway), and a Redis dependency to
 * make it exact would be a new piece of infrastructure for the estate to run.
 * If a second web container is ever added, this becomes per-container and the
 * effective limit doubles — worth knowing before scaling out.
 */
const BUCKET_CAPACITY = 8;
const BUCKET_REFILL_PER_MS = 4 / 1000;

const buckets = new Map<string, { tokens: number; at: number }>();

function takeToken(userId: string) {
  const now = Date.now();
  const bucket = buckets.get(userId) ?? { tokens: BUCKET_CAPACITY, at: now };

  bucket.tokens = Math.min(
    BUCKET_CAPACITY,
    bucket.tokens + (now - bucket.at) * BUCKET_REFILL_PER_MS,
  );
  bucket.at = now;

  if (bucket.tokens < 1) {
    buckets.set(userId, bucket);
    throw new PlayError("You are betting too fast. Give it a second.", 429);
  }

  bucket.tokens -= 1;
  buckets.set(userId, bucket);

  // The map would otherwise grow one entry per player who has ever bet and
  // never shrink. Sweeping on write keeps it bounded without a timer.
  if (buckets.size > 5_000) {
    for (const [key, value] of buckets) {
      if (now - value.at > 60_000) buckets.delete(key);
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Configuration                                                               */
/* -------------------------------------------------------------------------- */

export type ResolvedConfig = {
  key: string;
  enabled: boolean;
  minBet: number;
  maxBet: number;
  houseEdgeBp: number;
};

export async function gameConfig(key: string): Promise<ResolvedConfig> {
  const [row] = await db.select().from(gameConfigs).where(eq(gameConfigs.key, key)).limit(1);

  // A game with no config row is DISABLED, not defaulted.
  //
  // Defaulting would mean a typo in a game key silently opens a game with
  // whatever limits the fallback happened to carry. Refusing makes the missing
  // row visible the first time anyone tries to play it.
  if (!row) throw new PlayError(`unknown game: ${key}`, 404);

  return {
    key: row.key,
    enabled: row.enabled,
    minBet: row.minBet,
    maxBet: row.maxBet,
    houseEdgeBp: row.houseEdgeBp,
  };
}

function assertStake(config: ResolvedConfig, stake: number) {
  // Checked SERVER-SIDE on every bet, not just used to grey out a tile. A
  // disabled game whose endpoint still accepts bets is disabled only for people
  // who reload the page.
  if (!config.enabled) throw new PlayError("That game is closed right now.", 423);
  if (!Number.isInteger(stake)) throw new PlayError("Bets are in whole tokens.");
  if (stake < config.minBet) throw new PlayError(`The minimum bet is ${config.minBet.toLocaleString("en-US")} tokens.`);
  if (stake > config.maxBet) throw new PlayError(`The maximum bet is ${config.maxBet.toLocaleString("en-US")} tokens.`);
}

/* -------------------------------------------------------------------------- */
/* Settlement                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Updates the lifetime counters that feed the profile and the leaderboards.
 *
 * Kept as one SQL statement with `greatest()` rather than read-modify-write, so
 * concurrent bets from two tabs cannot lose an update to each other.
 */
async function bumpStats(
  tx: Tx,
  userId: string,
  stake: number,
  payout: number,
  multiplier: number,
): Promise<number> {
  const [row] = await tx
    .update(users)
    .set({
      totalWagered: sql`${users.totalWagered} + ${stake}`,
      totalWon: sql`${users.totalWon} + ${payout}`,
      betCount: sql`${users.betCount} + 1`,
      biggestWin: sql`greatest(${users.biggestWin}, ${payout - stake})`,
      biggestMultiplier: sql`greatest(${users.biggestMultiplier}, ${multiplier})`,
      lastSeenAt: new Date(),
    })
    .where(eq(users.id, userId))
    // Returned so the response can carry it: the header's level bar is derived
    // from turnover, and a solo bet never touches the socket.
    .returning({ totalWagered: users.totalWagered });

  return row.totalWagered;
}

export type SettledBet = {
  betId: string;
  stake: number;
  multiplier: number;
  payout: number;
  profit: number;
  balance: number;
  /** Lifetime turnover after this bet, so the header's level bar can move. */
  totalWagered: number;
  detail: Record<string, unknown>;
  /** The seed metadata for this exact round, so the client can verify it. */
  fairness: { serverSeedHash: string; clientSeed: string; nonce: number };
};

/* -------------------------------------------------------------------------- */
/* Instant games                                                               */
/* -------------------------------------------------------------------------- */

export async function placeInstantBet(
  user: User,
  gameKey: string,
  requestedStake: number,
  rawInput: unknown,
): Promise<SettledBet> {
  takeToken(user.id);

  const engine = getInstantEngine(gameKey);
  if (!engine) throw new PlayError(`unknown game: ${gameKey}`, 404);

  const config = await gameConfig(gameKey);
  const input = engine.parse(rawInput) as never;
  const stake = engine.stakeOf ? engine.stakeOf(input) : requestedStake;
  assertStake(config, stake);

  const pair = await activeSeedPair(user.id);

  return db.transaction(async (tx) => {
    // Order matters: reserve the nonce, THEN debit, THEN play.
    //
    // Reserving first means a bet that fails on insufficient funds still burns
    // its nonce — which looks wasteful and is deliberate. The alternative lets a
    // player probe a nonce with an unaffordable bet, see nothing happen, and
    // retry the same nonce with a stake they can cover, having learned nothing;
    // but it also means a failed debit rolls the nonce back, and rollback under
    // concurrency is exactly where the same nonce gets handed out twice.
    const nonce = await reserveNonce(tx, pair.id);
    await debit(tx, user.id, stake, "bet", { note: gameKey });

    const rng = createRng(pair.serverSeed, pair.clientSeed, nonce);
    const result = engine.play(input, rng, { houseEdgeBp: config.houseEdgeBp, stake });

    const payout = applyMultiplier(stake, result.multiplier);
    const profit = payout - stake;

    const [bet] = await tx
      .insert(bets)
      .values({
        userId: user.id,
        game: gameKey,
        seedPairId: pair.id,
        nonce,
        stake,
        multiplier: result.multiplier,
        payout,
        profit,
        detail: result.detail,
      })
      .returning({ id: bets.id });

    let balance: number;
    if (payout > 0) {
      balance = await credit(tx, user.id, payout, "payout", { betId: bet.id, note: gameKey });
    } else {
      const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, user.id));
      balance = row.balance;
    }

    const totalWagered = await bumpStats(tx, user.id, stake, payout, result.multiplier);

    return {
      betId: bet.id,
      stake,
      multiplier: result.multiplier,
      payout,
      profit,
      balance,
      totalWagered,
      detail: result.detail,
      fairness: {
        serverSeedHash: pair.serverSeedHash,
        clientSeed: pair.clientSeed,
        nonce,
      },
    };
  });
}

/* -------------------------------------------------------------------------- */
/* Stateful games                                                              */
/* -------------------------------------------------------------------------- */

export type RoundResponse = {
  open: true;
  game: string;
  stake: number;
  balance: number;
  view: RoundView;
  fairness: { serverSeedHash: string; clientSeed: string; nonce: number };
};

export type RoundOutcome = RoundResponse | ({ open: false; game: string } & SettledBet);

/**
 * Writes a settled multi-request round: deletes the active row, records the bet,
 * pays out and updates the counters.
 */
async function finishRound(
  tx: Tx,
  user: User,
  gameKey: string,
  roundId: string,
  totalStake: number,
  settled: { multiplier: number; detail: Record<string, unknown> },
  pair: { id: string; serverSeedHash: string; clientSeed: string },
  nonce: number,
): Promise<SettledBet> {
  await tx.delete(activeRounds).where(eq(activeRounds.id, roundId));

  const payout = applyMultiplier(totalStake, settled.multiplier);
  const profit = payout - totalStake;

  const [bet] = await tx
    .insert(bets)
    .values({
      userId: user.id,
      game: gameKey,
      seedPairId: pair.id,
      nonce,
      stake: totalStake,
      multiplier: settled.multiplier,
      payout,
      profit,
      detail: settled.detail,
    })
    .returning({ id: bets.id });

  let balance: number;
  if (payout > 0) {
    balance = await credit(tx, user.id, payout, "payout", { betId: bet.id, note: gameKey });
  } else {
    const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, user.id));
    balance = row.balance;
  }

  const totalWagered = await bumpStats(tx, user.id, totalStake, payout, settled.multiplier);

  return {
    betId: bet.id,
    stake: totalStake,
    multiplier: settled.multiplier,
    payout,
    profit,
    balance,
    totalWagered,
    detail: settled.detail,
    fairness: { serverSeedHash: pair.serverSeedHash, clientSeed: pair.clientSeed, nonce },
  };
}

export async function startRound(
  user: User,
  gameKey: string,
  stake: number,
  rawInput: unknown,
): Promise<RoundOutcome> {
  takeToken(user.id);

  const engine = getStatefulEngine(gameKey);
  if (!engine) throw new PlayError(`unknown game: ${gameKey}`, 404);

  const config = await gameConfig(gameKey);
  assertStake(config, stake);

  const input = engine.parseStart(rawInput) as never;
  const pair = await activeSeedPair(user.id);

  return db.transaction(async (tx) => {
    // The unique index on (user_id, game) is what actually prevents two open
    // rounds; this check exists to return a useful message instead of a
    // constraint violation.
    const [existing] = await tx
      .select({ id: activeRounds.id })
      .from(activeRounds)
      .where(and(eq(activeRounds.userId, user.id), eq(activeRounds.game, gameKey)))
      .limit(1);

    if (existing) throw new PlayError("Finish your current round first.", 409);

    const nonce = await reserveNonce(tx, pair.id);
    await debit(tx, user.id, stake, "bet", { note: gameKey });

    const rng = createRng(pair.serverSeed, pair.clientSeed, nonce);
    const step: StatefulStep = engine.start(input, rng, {
      houseEdgeBp: config.houseEdgeBp,
      stake,
    });

    const [round] = await tx
      .insert(activeRounds)
      .values({
        userId: user.id,
        game: gameKey,
        seedPairId: pair.id,
        nonce,
        stake,
        state: step.state,
      })
      .returning({ id: activeRounds.id });

    // Some rounds are over before the player acts — a dealt blackjack, a
    // non-tie hand of War, a lost first coin flip.
    if (step.settled) {
      const result = await finishRound(tx, user, gameKey, round.id, stake, step.settled, pair, nonce);
      return { open: false as const, game: gameKey, ...result };
    }

    const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, user.id));

    return {
      open: true as const,
      game: gameKey,
      stake,
      balance: row.balance,
      view: engine.redact(step.state),
      fairness: { serverSeedHash: pair.serverSeedHash, clientSeed: pair.clientSeed, nonce },
    };
  });
}

export async function actOnRound(
  user: User,
  gameKey: string,
  rawAction: unknown,
): Promise<RoundOutcome> {
  // Actions count against the same bucket as bets: "hit" on blackjack deals a
  // card and writes state, so a script spamming it costs exactly as much as a
  // script spamming new rounds.
  takeToken(user.id);

  const engine = getStatefulEngine(gameKey);
  if (!engine) throw new PlayError(`unknown game: ${gameKey}`, 404);

  const config = await gameConfig(gameKey);
  const action = engine.parseAction(rawAction) as never;

  return db.transaction(async (tx) => {
    // `for update` locks the round row for the length of the transaction, so
    // two rapid clicks on "hit" cannot both read the same state and each deal
    // themselves a card from it.
    const [round] = await tx
      .select()
      .from(activeRounds)
      .where(and(eq(activeRounds.userId, user.id), eq(activeRounds.game, gameKey)))
      .for("update")
      .limit(1);

    if (!round) throw new PlayError("no round in progress", 404);

    const [pair] = await tx
      .select()
      .from(seedPairs)
      .where(eq(seedPairs.id, round.seedPairId!))
      .limit(1);

    if (!pair) throw new PlayError("this round's seed pair is missing", 500);

    let step: StatefulStep;
    try {
      step = engine.act(round.state as Record<string, unknown>, action, {
        houseEdgeBp: config.houseEdgeBp,
        stake: round.stake,
      });
    } catch (error) {
      // Engines throw plain Errors for illegal moves ("not a pair", "already
      // revealed"). Those are the player's fault, not the server's.
      throw new PlayError(error instanceof Error ? error.message : "illegal move", 400);
    }

    let totalStake = round.stake;

    // Doubling, splitting, insurance, letting a streak ride. The engine asked;
    // the wallet decides whether the player can afford it.
    if (step.stakeDelta && step.stakeDelta > 0) {
      await debit(tx, user.id, step.stakeDelta, "bet", { note: `${gameKey} raise` });
      totalStake += step.stakeDelta;
    }

    if (step.settled) {
      const result = await finishRound(
        tx,
        user,
        gameKey,
        round.id,
        totalStake,
        step.settled,
        pair,
        round.nonce,
      );
      return { open: false as const, game: gameKey, ...result };
    }

    await tx
      .update(activeRounds)
      .set({ state: step.state, stake: totalStake, updatedAt: new Date() })
      .where(eq(activeRounds.id, round.id));

    const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, user.id));

    return {
      open: true as const,
      game: gameKey,
      stake: totalStake,
      balance: row.balance,
      view: engine.redact(step.state),
      fairness: { serverSeedHash: pair.serverSeedHash, clientSeed: pair.clientSeed, nonce: round.nonce },
    };
  });
}

/** The round a player left open, if any — so a reload resumes rather than loses it. */
export async function openRound(user: User, gameKey: string): Promise<RoundResponse | null> {
  const engine = getStatefulEngine(gameKey);
  if (!engine) return null;

  const [round] = await db
    .select()
    .from(activeRounds)
    .where(and(eq(activeRounds.userId, user.id), eq(activeRounds.game, gameKey)))
    .limit(1);

  if (!round) return null;

  const [pair] = await db.select().from(seedPairs).where(eq(seedPairs.id, round.seedPairId!)).limit(1);

  return {
    open: true,
    game: gameKey,
    stake: round.stake,
    balance: user.balance,
    view: engine.redact(round.state as Record<string, unknown>),
    fairness: {
      serverSeedHash: pair?.serverSeedHash ?? "",
      clientSeed: pair?.clientSeed ?? "",
      nonce: round.nonce,
    },
  };
}
