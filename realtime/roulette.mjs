import { hashServerSeed, ints, newServerSeed } from "../shared/fair.mjs";
import { sql } from "./db.mjs";
import { broadcast, pushWallet, pushFeed, send } from "./hub.mjs";
import { credit, debit, InsufficientFunds, recordBet } from "./wallet.mjs";
import { hasUnlock, UNLOCKS } from "../shared/levels.mjs";
import {
  coversFor,
  MAX_BETS,
  mergeBets,
  pocketColor,
  POCKETS,
  settleSpin,
  totalStaked,
} from "../shared/roulette.mjs";

/**
 * Live Roulette: one wheel, one spin, everybody's chips on the same felt.
 *
 * The layout and the payouts come from shared/roulette.mjs, the same file the solo game uses.
 */

const BETTING_MS = 20_000;
const SPIN_MS = 8_000;
const RESULT_MS = 5_000;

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
    // Everybody sees everybody's chips, as at a real table.
    bets: entry.bets,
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
    // Known to everyone from the moment the ball is released, so someone who joins in the
    // middle of a spin sees the same wheel as the rest of the table.
    pocket: state.phase === "betting" ? null : (state.round?.pocket ?? null),
    serverSeed: state.phase === "result" ? state.round?.serverSeed : null,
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
    roundId: state.round.id,
    pocket: state.round.pocket,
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
    const { totalStake: stake, totalReturn: ret, results } = settleSpin(entry.bets, pocket);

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
            color: pocketColor(pocket),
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
    { roundId, pocket, color: pocketColor(pocket) },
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
    send(clientId, { t: "roulette:refused", message: "Betting is closed. Wait for the next spin." });
    return;
  }

  if (!hasUnlock(user.totalWagered, "liveRounds", user.levelOverride)) {
    send(clientId, {
      t: "roulette:refused",
      message: `Live Roulette unlocks at level ${UNLOCKS.liveRounds}.`,
    });
    return;
  }

  if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > MAX_BETS) {
    send(clientId, { t: "roulette:refused", message: "Place at least one chip." });
    return;
  }

  const bets = [];
  for (const raw of incoming) {
    const bet = {
      type: String(raw?.type ?? ""),
      numbers: Array.isArray(raw?.numbers) ? raw.numbers.map(Number).slice(0, 6) : [],
      index: raw?.index == null ? undefined : Number(raw.index),
      amount: Number(raw?.amount),
    };
    if (coversFor(bet) === null || !Number.isSafeInteger(bet.amount) || bet.amount <= 0) {
      send(clientId, { t: "roulette:refused", message: "That is not a spot on the layout." });
      return;
    }
    bets.push(bet);
  }

  const cleaned = mergeBets(bets);
  const total = totalStaked(cleaned);
  const round = state.round;
  const roundId = round.id;

  const [config] = await sql`select enabled, min_bet, max_bet from game_configs where key = 'live-roulette'`;
  if (!config?.enabled) {
    send(clientId, { t: "roulette:refused", message: "The table is closed." });
    return;
  }
  // The limit is per spin. Checking each confirmation on its own let you pass it by confirming
  // several times.
  const already = state.players.get(user.id)?.total ?? 0;
  if (already + total < Number(config.min_bet) || already + total > Number(config.max_bet)) {
    send(clientId, {
      t: "roulette:refused",
      message: `The table takes ${Number(config.min_bet).toLocaleString("en-US")} to ${Number(config.max_bet).toLocaleString("en-US")} tokens per spin.`,
    });
    return;
  }
  if (state.phase !== "betting" || state.round !== round) {
    send(clientId, { t: "roulette:refused", message: "Too late for this spin." });
    return;
  }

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
      send(clientId, { t: "roulette:refused", message: "You don't have enough tokens." });
    } else {
      console.error("[roulette] bet failed", error);
      send(clientId, { t: "roulette:refused", message: "Those bets could not be placed. Try again." });
    }
    return;
  }

  const existing = state.players.get(user.id);
  if (existing) {
    existing.bets = mergeBets([...existing.bets, ...cleaned]);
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
    color: pocketColor(row.pocket),
  }));

  await openBetting();
  console.log("[roulette] running");
}

export function stop() {
  clearTimeout(state.timer);
}
