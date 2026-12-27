import { hashServerSeed, ints, newServerSeed } from "../shared/fair.mjs";
import { sql } from "./db.mjs";
import { broadcast, pushWallet, pushFeed, send } from "./hub.mjs";
import { credit, debit, InsufficientFunds, recordBet } from "./wallet.mjs";
import { hasUnlock, UNLOCKS } from "../shared/levels.mjs";

/**
 * Live Roulette — one wheel, one spin, everybody's chips on the same felt.
 *
 * The bet grid and the payouts are IDENTICAL to the solo game. That is not a
 * coincidence to be maintained by hand: `settleSpin` in
 * src/server/games/roulette.ts is the reference implementation, and the payout
 * table below is a transcription of it for this process, which cannot import
 * TypeScript.
 *
 * If the two ever disagree, the same bet pays differently depending on which
 * page you placed it from, and the only way anyone finds out is a player
 * comparing screenshots.
 */

const BETTING_MS = 20_000;
const SPIN_MS = 8_000;
const RESULT_MS = 5_000;

const POCKETS = 37;

const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export const WHEEL_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];

const GENESIS = "boardwalk-roulette-genesis";

const state = {
  phase: "betting", // betting | spinning | result
  round: null,
  startedAt: 0,
  /** userId -> { username, avatarHue, bets: [...], total } */
  players: new Map(),
  history: [],
  timer: null,
};

/* -------------------------------------------------------------------------- */
/* Bet resolution — mirrors src/server/games/roulette.ts                       */
/* -------------------------------------------------------------------------- */

function resolveBet(bet) {
  const range = (from, count) => Array.from({ length: count }, (_, i) => i + from);

  switch (bet.type) {
    case "straight":
      return { covers: bet.numbers.slice(0, 1), multiplier: 36 };
    case "split":
      return { covers: bet.numbers.slice(0, 2), multiplier: 18 };
    case "street":
      return { covers: bet.numbers.slice(0, 3), multiplier: 12 };
    case "corner":
      return { covers: bet.numbers.slice(0, 4), multiplier: 9 };
    case "sixline":
      return { covers: bet.numbers.slice(0, 6), multiplier: 6 };
    case "column":
      return { covers: range(1, 36).filter((n) => (n - 1) % 3 === (bet.index ?? 0)), multiplier: 3 };
    case "dozen":
      return { covers: range((bet.index ?? 0) * 12 + 1, 12), multiplier: 3 };
    case "red":
      return { covers: [...RED], multiplier: 2 };
    case "black":
      return { covers: range(1, 36).filter((n) => !RED.has(n)), multiplier: 2 };
    case "odd":
      return { covers: range(1, 36).filter((n) => n % 2 === 1), multiplier: 2 };
    case "even":
      return { covers: range(1, 36).filter((n) => n % 2 === 0), multiplier: 2 };
    case "low":
      return { covers: range(1, 18), multiplier: 2 };
    case "high":
      return { covers: range(19, 18), multiplier: 2 };
    default:
      return { covers: [], multiplier: 0 };
  }
}

const VALID_TYPES = new Set([
  "straight", "split", "street", "corner", "sixline",
  "column", "dozen", "red", "black", "odd", "even", "low", "high",
]);

/* -------------------------------------------------------------------------- */
/* View                                                                        */
/* -------------------------------------------------------------------------- */

function playerList() {
  return [...state.players.entries()].map(([userId, entry]) => ({
    userId,
    username: entry.username,
    avatarHue: entry.avatarHue,
    avatarKey: entry.avatarKey,
    total: entry.total,
    betCount: entry.bets.length,
  }));
}

export function snapshot(userId = null) {
  return {
    t: "roulette:state",
    phase: state.phase,
    roundId: state.round?.id ?? null,
    serverSeedHash: state.round?.serverSeedHash ?? null,
    clientSeed: state.round?.clientSeed ?? null,
    nonce: state.round?.nonce ?? null,
    endsIn: Math.max(
      0,
      (state.phase === "betting" ? BETTING_MS : state.phase === "spinning" ? SPIN_MS : RESULT_MS) -
        (Date.now() - state.startedAt),
    ),
    pocket: state.phase === "result" ? state.round?.pocket : null,
    serverSeed: state.phase === "result" ? state.round?.serverSeed : null,
    wheelIndex: state.phase === "result" ? WHEEL_ORDER.indexOf(state.round.pocket) : null,
    players: playerList(),
    history: state.history,
    // The caller's own chips on the felt, so a reconnect redraws them.
    myBets: userId ? (state.players.get(userId)?.bets ?? []) : [],
  };
}

/* -------------------------------------------------------------------------- */
/* Lifecycle                                                                   */
/* -------------------------------------------------------------------------- */

async function openBetting() {
  const serverSeed = newServerSeed();

  // Same chain as Crash: the previous round's revealed seed is this round's
  // client seed, so the house cannot choose a seed after seeing the bets.
  const [previous] = await sql`
    select server_seed, nonce from roulette_rounds
     where state = 'done' order by started_at desc limit 1
  `;

  const clientSeed = previous?.server_seed ?? GENESIS;
  const nonce = previous ? Number(previous.nonce) + 1 : 1;
  const pocket = ints(serverSeed, clientSeed, nonce, 1, POCKETS)[0];

  const [row] = await sql`
    insert into roulette_rounds (server_seed, server_seed_hash, client_seed, nonce, pocket, state)
    values (${serverSeed}, ${hashServerSeed(serverSeed)}, ${clientSeed}, ${nonce}, ${pocket}, 'betting')
    returning id
  `;

  state.round = {
    id: row.id,
    serverSeed,
    serverSeedHash: hashServerSeed(serverSeed),
    clientSeed,
    nonce,
    pocket,
  };
  state.phase = "betting";
  state.startedAt = Date.now();
  state.players = new Map();

  broadcast("roulette", snapshot());
  state.timer = setTimeout(spin, BETTING_MS);
}

function spin() {
  state.phase = "spinning";
  state.startedAt = Date.now();

  // The pocket is already decided and is sent NOW, with the animation duration,
  // so every client's wheel lands on the same number at the same moment rather
  // than each one guessing and snapping.
  broadcast("roulette", {
    t: "roulette:spin",
    pocket: state.round.pocket,
    wheelIndex: WHEEL_ORDER.indexOf(state.round.pocket),
    durationMs: SPIN_MS,
  });

  state.timer = setTimeout(settle, SPIN_MS);
}

async function settle() {
  state.phase = "result";
  state.startedAt = Date.now();

  const pocket = state.round.pocket;
  const roundId = state.round.id;

  let totalWagered = 0;
  let totalPaid = 0;

  for (const [userId, entry] of state.players) {
    let stake = 0;
    let ret = 0;

    const results = entry.bets.map((bet) => {
      const { covers, multiplier } = resolveBet(bet);
      const won = covers.includes(pocket);
      const payout = won ? Math.floor(bet.amount * multiplier) : 0;
      stake += bet.amount;
      ret += payout;
      return { ...bet, won, payout };
    });

    totalWagered += stake;
    totalPaid += ret;

    try {
      await sql.begin(async (tx) => {
        const betId = await recordBet(tx, {
          userId,
          game: "live-roulette",
          stake,
          multiplier: stake > 0 ? ret / stake : 0,
          payout: ret,
          detail: {
            pocket,
            color: pocket === 0 ? "green" : RED.has(pocket) ? "red" : "black",
            bets: results,
          },
          roundId,
        });
        if (ret > 0) {
          await credit(tx, userId, ret, "payout", { betId, note: "live-roulette" });
        }

        await tx`
          update roulette_bets set payout = ${ret}, settled = true
           where round_id = ${roundId} and user_id = ${userId}
        `;
      });

      await pushWallet(userId);

      pushFeed({
        id: `${roundId}:${userId}`,
        game: "live-roulette",
        username: entry.username,
        avatarHue: entry.avatarHue,
    avatarKey: entry.avatarKey,
        stake,
        multiplier: stake > 0 ? ret / stake : 0,
        payout: ret,
        profit: ret - stake,
        at: new Date().toISOString(),
      });
    } catch (error) {
      console.error("[roulette] settlement failed for", userId, error);
    }
  }

  await sql`
    update roulette_rounds
       set state = 'done', ended_at = now(),
           total_wagered = ${totalWagered}, total_paid = ${totalPaid}
     where id = ${roundId}
  `;

  state.history = [
    { roundId, pocket, color: pocket === 0 ? "green" : RED.has(pocket) ? "red" : "black" },
    ...state.history,
  ].slice(0, 25);

  broadcast("roulette", {
    t: "roulette:result",
    roundId,
    pocket,
    serverSeed: state.round.serverSeed,
    clientSeed: state.round.clientSeed,
    nonce: state.round.nonce,
    history: state.history,
  });

  state.timer = setTimeout(() => {
    openBetting().catch((error) => {
      console.error("[roulette] could not open a round", error);
      state.timer = setTimeout(() => void openBetting(), 5_000);
    });
  }, RESULT_MS);
}

/* -------------------------------------------------------------------------- */
/* Player actions                                                              */
/* -------------------------------------------------------------------------- */

export async function placeBets(clientId, user, incoming) {
  if (state.phase !== "betting") {
    send(clientId, { t: "error", message: "Betting is closed — wait for the next spin." });
    return;
  }

  if (!hasUnlock(user.totalWagered, "liveRounds", user.levelOverride)) {
    send(clientId, {
      t: "error",
      message: `Live Roulette unlocks at level ${UNLOCKS.liveRounds}.`,
    });
    return;
  }

  if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > 40) {
    send(clientId, { t: "error", message: "Invalid bets." });
    return;
  }

  const cleaned = [];
  let total = 0;

  for (const raw of incoming) {
    if (!VALID_TYPES.has(raw?.type)) {
      send(clientId, { t: "error", message: "Invalid bet type." });
      return;
    }
    const amount = Math.floor(Number(raw.amount));
    if (!Number.isInteger(amount) || amount <= 0) {
      send(clientId, { t: "error", message: "Invalid stake." });
      return;
    }
    const numbers = Array.isArray(raw.numbers)
      ? raw.numbers.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 36).slice(0, 6)
      : [];

    cleaned.push({ type: raw.type, numbers, index: raw.index ?? undefined, amount });
    total += amount;
  }

  const [config] = await sql`select enabled, min_bet, max_bet from game_configs where key = 'live-roulette'`;
  if (!config?.enabled) {
    send(clientId, { t: "error", message: "The table is closed." });
    return;
  }
  if (total < Number(config.min_bet) || total > Number(config.max_bet)) {
    send(clientId, { t: "error", message: "Total stake is outside the table limits." });
    return;
  }

  const roundId = state.round.id;

  try {
    // Chips leave the balance the moment they are placed on the felt, exactly
    // as they would at a real table. Charging at settlement instead would let a
    // player bet more than they hold and simply not be there when it resolves.
    //
    // The debit and the roulette_bets row are ONE transaction: the round lives
    // in this process's memory, so a restart between them would take the chips
    // with nothing on disk to refund from.
    await sql.begin(async (tx) => {
      await debit(tx, user.id, total, "bet", { note: "live-roulette" });
      await tx`
        insert into roulette_bets (round_id, user_id, selections, stake)
        values (${roundId}, ${user.id}, ${tx.json(cleaned)}, ${total})
      `;
    });
  } catch (error) {
    if (error instanceof InsufficientFunds) {
      send(clientId, { t: "error", message: "Not enough chips." });
    } else {
      console.error("[roulette] bet failed", error);
      send(clientId, { t: "error", message: "Could not place those bets." });
    }
    return;
  }

  const existing = state.players.get(user.id);
  if (existing) {
    existing.bets.push(...cleaned);
    existing.total += total;
  } else {
    state.players.set(user.id, {
      username: user.displayName,
      avatarHue: user.avatarHue,
      avatarKey: user.avatarKey,
      bets: cleaned,
      total,
    });
  }

  await pushWallet(user.id);

  send(clientId, { t: "roulette:accepted", bets: state.players.get(user.id).bets });
  broadcast("roulette", { t: "roulette:players", players: playerList() });
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                        */
/* -------------------------------------------------------------------------- */

export async function start() {
  // Same restart policy as Crash: an unfinished round is abandoned, and any
  // chips already on the felt go back. `roulette_bets` is what makes that
  // possible — the in-memory round died with the old process.
  const stale = await sql`select id from roulette_rounds where state in ('betting', 'spinning')`;
  for (const round of stale) {
    await sql.begin(async (tx) => {
      const unsettled = await tx`
        select user_id, stake from roulette_bets where round_id = ${round.id} and not settled
      `;
      for (const bet of unsettled) {
        await credit(tx, bet.user_id, Number(bet.stake), "adjustment", {
          note: "roulette round abandoned on restart",
        });
      }
      await tx`update roulette_bets set settled = true where round_id = ${round.id}`;
      await tx`update roulette_rounds set state = 'done', ended_at = now() where id = ${round.id}`;
    });
    console.log(`[roulette] refunded abandoned round ${round.id}`);
  }

  const rows = await sql`
    select id, pocket from roulette_rounds where state = 'done'
    order by started_at desc limit 25
  `;
  state.history = rows.map((row) => ({
    roundId: row.id,
    pocket: row.pocket,
    color: row.pocket === 0 ? "green" : RED.has(row.pocket) ? "red" : "black",
  }));

  await openBetting();
  console.log("[roulette] running");
}

export function stop() {
  clearTimeout(state.timer);
}
