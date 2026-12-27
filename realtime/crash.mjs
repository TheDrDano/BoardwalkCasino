import { crashPoint, hashServerSeed, newServerSeed } from "../shared/fair.mjs";
import { applyMultiplier } from "../shared/chips.mjs";
import { sql } from "./db.mjs";
import { broadcast, pushWallet, pushFeed, send } from "./hub.mjs";
import { credit, debit, InsufficientFunds, recordBet } from "./wallet.mjs";
import { hasUnlock, UNLOCKS } from "../shared/levels.mjs";

/**
 * Crash — the shared-round game.
 *
 * ============================================================================
 * ONE ROUND, EVERYBODY IN IT, THE SERVER DECIDES EVERYTHING.
 * ============================================================================
 *
 * A round runs: BETTING (7s) → RUNNING (the curve climbs) → BUST (4s) → repeat,
 * forever, whether or not anyone is watching. That last part matters — a loop
 * that only ticks when someone is connected produces a game where the first
 * player to arrive always sees a fresh round, which is a tell that the rounds
 * are being generated for them rather than existing independently.
 *
 * The client renders the multiplier from the server's ticks and NEVER computes
 * its own. A client-side curve drifts by a few milliseconds, and a few
 * milliseconds at 8x is a visibly different number than the one the player was
 * paid at — which reads as theft even when it isn't.
 *
 * ============================================================================
 * THE SEED CHAIN
 * ============================================================================
 *
 * Each round's `clientSeed` is the PREVIOUS round's revealed `serverSeed`.
 *
 * That is what makes the commitment meaningful without a per-player seed:
 *
 *   - the hash of round N's server seed is published before betting opens, so
 *     the bust point is fixed before a single chip is staked;
 *   - round N's server seed is published the instant it busts, which both opens
 *     that commitment and fixes half the input to round N+1;
 *   - so the house cannot pick a seed after seeing the bets — round N+1's
 *     client seed was determined by a value it had already published.
 *
 * The whole history is replayable from the genesis seed forward.
 */

const BETTING_MS = 7_000;
const BUST_PAUSE_MS = 4_000;
const TICK_MS = 50;

/** Rounds are capped so a freak seed cannot leave the game running for hours. */
const MAX_ROUND_MS = 120_000;

/**
 * The curve. `e^(k·t)` with k chosen so the multiplier passes 2x at ~11.5s and
 * 10x at ~38s — slow enough to be a decision, fast enough to be a game.
 */
const GROWTH = 0.00006;
export const multiplierAt = (elapsedMs) =>
  Math.floor(Math.exp(GROWTH * elapsedMs) * 100) / 100;

/** Inverse, used to schedule the bust precisely rather than polling for it. */
const timeToReach = (multiplier) => Math.log(multiplier) / GROWTH;

const GENESIS = "boardwalk-crash-genesis";

const state = {
  phase: "idle", // betting | running | bust
  round: null, // { id, serverSeed, serverSeedHash, clientSeed, nonce, crashPoint }
  startedAt: 0,
  bets: new Map(), // userId -> { stake, autoCashout, cashedAt, payout, username, avatarHue }
  history: [],
  timer: null,
  ticker: null,
};

/* -------------------------------------------------------------------------- */
/* Public view                                                                 */
/* -------------------------------------------------------------------------- */

function playerList() {
  return [...state.bets.entries()].map(([userId, bet]) => ({
    userId,
    username: bet.username,
    avatarHue: bet.avatarHue,
    avatarKey: bet.avatarKey,
    stake: bet.stake,
    autoCashout: bet.autoCashout,
    cashedAt: bet.cashedAt,
    payout: bet.payout,
  }));
}

export function snapshot() {
  return {
    t: "crash:state",
    phase: state.phase,
    roundId: state.round?.id ?? null,
    // The COMMITMENT, never the seed itself — publishing the seed before the
    // bust would hand every connected client the answer.
    serverSeedHash: state.round?.serverSeedHash ?? null,
    clientSeed: state.round?.clientSeed ?? null,
    nonce: state.round?.nonce ?? null,
    // Milliseconds until betting closes, so a client that joins mid-window
    // renders a correct countdown instead of a full one.
    endsIn:
      state.phase === "betting"
        ? Math.max(0, BETTING_MS - (Date.now() - state.startedAt))
        : 0,
    multiplier: state.phase === "running" ? multiplierAt(Date.now() - state.startedAt) : 1,
    crashPoint: state.phase === "bust" ? state.round?.crashPoint : null,
    serverSeed: state.phase === "bust" ? state.round?.serverSeed : null,
    players: playerList(),
    history: state.history,
  };
}

/* -------------------------------------------------------------------------- */
/* Round lifecycle                                                             */
/* -------------------------------------------------------------------------- */

async function openBetting() {
  const serverSeed = newServerSeed();

  // The chain: this round's client seed is the last round's revealed server
  // seed. On the very first round there is nothing to chain from, so a fixed
  // published genesis string stands in.
  const [previous] = await sql`
    select server_seed, nonce
      from crash_rounds
     where state = 'crashed'
     order by started_at desc
     limit 1
  `;

  const clientSeed = previous?.server_seed ?? GENESIS;
  const nonce = previous ? Number(previous.nonce) + 1 : 1;

  const point = crashPoint(serverSeed, clientSeed, nonce, 100);

  const [row] = await sql`
    insert into crash_rounds (server_seed, server_seed_hash, client_seed, nonce, crash_point, state)
    values (${serverSeed}, ${hashServerSeed(serverSeed)}, ${clientSeed}, ${nonce}, ${point}, 'betting')
    returning id
  `;

  state.round = {
    id: row.id,
    serverSeed,
    serverSeedHash: hashServerSeed(serverSeed),
    clientSeed,
    nonce,
    crashPoint: point,
  };
  state.phase = "betting";
  state.startedAt = Date.now();
  state.bets = new Map();

  broadcast("crash", snapshot());

  state.timer = setTimeout(startRunning, BETTING_MS);
}

function startRunning() {
  state.phase = "running";
  state.startedAt = Date.now();

  sql`update crash_rounds set state = 'running' where id = ${state.round.id}`.catch(() => {});

  broadcast("crash", { t: "crash:start", roundId: state.round.id, players: playerList() });

  // Tick for the animation, and check auto-cashouts as we go.
  state.ticker = setInterval(onTick, TICK_MS);

  // The bust is SCHEDULED, not detected by a tick comparison.
  //
  // Waiting for a tick to notice `multiplier >= crashPoint` means the round
  // ends up to one tick late, so the last tick broadcast can exceed the bust
  // point — and a player who cashed out in that window would have been paid at
  // a multiplier the round never legitimately reached.
  const ms = Math.min(timeToReach(state.round.crashPoint), MAX_ROUND_MS);
  state.timer = setTimeout(bust, ms);
}

function onTick() {
  const elapsed = Date.now() - state.startedAt;
  const multiplier = multiplierAt(elapsed);

  // Auto-cashouts are settled by the SERVER, on this tick, so a player whose
  // connection dropped at 1.2x still gets paid at the 2.0x they set. Leaving it
  // to the client would make a dropped connection a lost bet.
  for (const [userId, bet] of state.bets) {
    if (bet.cashedAt || !bet.autoCashout) continue;
    if (multiplier >= bet.autoCashout) {
      // Pay at the level they ASKED for, not at the tick's multiplier — the
      // tick may have overshot by a few hundredths and the player did not ask
      // for those.
      void cashOut(userId, bet.autoCashout, true);
    }
  }

  broadcast("crash", { t: "crash:tick", multiplier });
}

async function bust() {
  clearInterval(state.ticker);
  state.ticker = null;
  state.phase = "bust";

  const point = state.round.crashPoint;
  const roundId = state.round.id;

  // Everyone still in loses. Their stake was already debited when they bet, so
  // settlement here is only a bet record — no chips move.
  const losers = [...state.bets.entries()].filter(([, bet]) => !bet.cashedAt);

  let totalWagered = 0;
  let totalPaid = 0;
  for (const bet of state.bets.values()) {
    totalWagered += bet.stake;
    totalPaid += bet.payout ?? 0;
  }

  try {
    await sql.begin(async (tx) => {
      for (const [userId, bet] of losers) {
        await recordBet(tx, {
          userId,
          game: "crash",
          stake: bet.stake,
          multiplier: 0,
          payout: 0,
          detail: { crashPoint: point, cashedAt: null, autoCashout: bet.autoCashout },
          roundId,
        });
      }

      await tx`
        update crash_rounds
           set state = 'crashed', ended_at = now(),
               total_wagered = ${totalWagered}, total_paid = ${totalPaid},
               player_count = ${state.bets.size}
         where id = ${roundId}
      `;
    });
  } catch (error) {
    console.error("[crash] settlement failed", error);
  }

  for (const [userId, bet] of losers) {
    pushFeed({
      id: `${roundId}:${userId}`,
      game: "crash",
      username: bet.username,
      avatarHue: bet.avatarHue,
      avatarKey: bet.avatarKey,
    avatarKey: bet.avatarKey,
      stake: bet.stake,
      multiplier: 0,
      payout: 0,
      profit: -bet.stake,
      at: new Date().toISOString(),
    });
  }

  state.history = [{ point, roundId }, ...state.history].slice(0, 30);

  broadcast("crash", {
    t: "crash:bust",
    roundId,
    crashPoint: point,
    // THE REVEAL. This is what opens the commitment published before betting,
    // and it becomes the next round's client seed.
    serverSeed: state.round.serverSeed,
    serverSeedHash: state.round.serverSeedHash,
    clientSeed: state.round.clientSeed,
    nonce: state.round.nonce,
    history: state.history,
  });

  state.timer = setTimeout(() => {
    openBetting().catch((error) => {
      console.error("[crash] could not open a round", error);
      // Never leave the loop dead. A database blip must not require a restart
      // to get the game back.
      state.timer = setTimeout(() => void openBetting(), 5_000);
    });
  }, BUST_PAUSE_MS);
}

/* -------------------------------------------------------------------------- */
/* Player actions                                                              */
/* -------------------------------------------------------------------------- */

export async function placeBet(clientId, user, { stake, autoCashout }) {
  if (state.phase !== "betting") {
    send(clientId, { t: "error", message: "Betting is closed for this round." });
    return;
  }
  if (state.bets.has(user.id)) {
    send(clientId, { t: "error", message: "You already have a bet in this round." });
    return;
  }

  if (!hasUnlock(user.totalWagered, "liveRounds", user.levelOverride)) {
    send(clientId, {
      t: "error",
      message: `Crash unlocks at level ${UNLOCKS.liveRounds}. Try the solo games first.`,
    });
    return;
  }

  const amount = Math.floor(Number(stake));
  if (!Number.isInteger(amount) || amount <= 0) {
    send(clientId, { t: "error", message: "Invalid stake." });
    return;
  }

  const [config] = await sql`select enabled, min_bet, max_bet from game_configs where key = 'crash'`;
  if (!config?.enabled) {
    send(clientId, { t: "error", message: "Crash is currently unavailable." });
    return;
  }
  if (amount < Number(config.min_bet) || amount > Number(config.max_bet)) {
    send(clientId, { t: "error", message: "Stake is outside the table limits." });
    return;
  }

  const auto = autoCashout ? Math.max(1.01, Number(autoCashout)) : null;
  const roundId = state.round.id;

  try {
    await sql.begin(async (tx) => {
      await debit(tx, user.id, amount, "bet", { note: "crash" });
      // The unique index on (round_id, user_id) is the real guard against a
      // double-click staking twice; the in-memory check above is only faster.
      await tx`
        insert into crash_bets (round_id, user_id, stake, auto_cashout)
        values (${roundId}, ${user.id}, ${amount}, ${auto})
      `;
    });
  } catch (error) {
    if (error instanceof InsufficientFunds) {
      send(clientId, { t: "error", message: "Not enough chips." });
    } else {
      console.error("[crash] bet failed", error);
      send(clientId, { t: "error", message: "Could not place that bet." });
    }
    return;
  }

  // The round may have started while the database was working. The chips are
  // committed and the bet row exists, so the bet stands for THIS round — it is
  // in, and it will be settled at the bust like everyone else's.
  state.bets.set(user.id, {
    stake: amount,
    autoCashout: auto,
    cashedAt: null,
    payout: 0,
    username: user.displayName,
    avatarHue: user.avatarHue,
    avatarKey: user.avatarKey,
  });

  await pushWallet(user.id);

  broadcast("crash", { t: "crash:players", players: playerList() });
}

export async function cashOut(userId, atMultiplier = null, automatic = false) {
  if (state.phase !== "running") return;

  const bet = state.bets.get(userId);
  if (!bet || bet.cashedAt) return;

  const elapsed = Date.now() - state.startedAt;
  const live = multiplierAt(elapsed);

  // A manual cash-out is paid at the multiplier the server is showing right
  // now, capped at the bust point — a request that arrives a few milliseconds
  // late must never be paid above the level the round actually reached.
  const multiplier = Math.min(atMultiplier ?? live, state.round.crashPoint);

  if (multiplier < 1) return;

  // Claim the cash-out in memory FIRST. The database write below is async, and
  // without this a second click (or a tick firing an auto-cashout at the same
  // instant) would pay the same bet twice.
  bet.cashedAt = multiplier;

  const payout = applyMultiplier(bet.stake, multiplier);
  bet.payout = payout;

  const roundId = state.round.id;

  try {
    await sql.begin(async (tx) => {
      const betId = await recordBet(tx, {
        userId,
        game: "crash",
        stake: bet.stake,
        multiplier,
        payout,
        detail: { crashPoint: null, cashedAt: multiplier, automatic },
        roundId,
      });
      await credit(tx, userId, payout, "payout", { betId, note: "crash" });

      await tx`
        update crash_bets
           set cashed_at = ${multiplier}, payout = ${payout}
         where round_id = ${roundId} and user_id = ${userId}
      `;
    });

    await pushWallet(userId);
  } catch (error) {
    console.error("[crash] cashout failed", error);
    // Roll back the in-memory claim so the player is not silently left with
    // nothing: they stay in the round and can try again, or lose at the bust.
    bet.cashedAt = null;
    bet.payout = 0;
    return;
  }

  pushFeed({
    id: `${roundId}:${userId}`,
    game: "crash",
    username: bet.username,
    avatarHue: bet.avatarHue,
    avatarKey: bet.avatarKey,
    stake: bet.stake,
    multiplier,
    payout,
    profit: payout - bet.stake,
    at: new Date().toISOString(),
  });

  broadcast("crash", {
    t: "crash:cashout",
    userId,
    username: bet.username,
    multiplier,
    payout,
    players: playerList(),
  });
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                        */
/* -------------------------------------------------------------------------- */

export async function start() {
  // Any round left mid-flight by a restart is abandoned rather than resumed.
  // Its bets were debited and never settled, so they are refunded — the
  // alternative is silently keeping chips for a round that never finished.
  const stale = await sql`
    select id from crash_rounds where state in ('betting', 'running')
  `;

  for (const round of stale) {
    await sql.begin(async (tx) => {
      const staleBets = await tx`
        select user_id, stake from crash_bets where round_id = ${round.id} and cashed_at is null
      `;
      for (const bet of staleBets) {
        await credit(tx, bet.user_id, Number(bet.stake), "adjustment", {
          note: "crash round abandoned on restart",
        });
      }
      await tx`update crash_rounds set state = 'crashed', ended_at = now() where id = ${round.id}`;
    });
    console.log(`[crash] refunded abandoned round ${round.id}`);
  }

  const rows = await sql`
    select id, crash_point from crash_rounds where state = 'crashed'
    order by started_at desc limit 30
  `;
  state.history = rows.map((row) => ({ roundId: row.id, point: Number(row.crash_point) }));

  await openBetting();
  console.log("[crash] running");
}

export function stop() {
  clearTimeout(state.timer);
  clearInterval(state.ticker);
}

export const debugState = () => ({ phase: state.phase, players: state.bets.size });
