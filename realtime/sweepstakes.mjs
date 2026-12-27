import { floats, hashServerSeed, newServerSeed } from "../shared/fair.mjs";
import { drawWinners, splitPrizes, SWEEPSTAKES, ticketsFor } from "../shared/rewards.mjs";
import { hasUnlock } from "../shared/levels.mjs";
import { sql } from "./db.mjs";
import { broadcast } from "./hub.mjs";
import { credit } from "./wallet.mjs";

/**
 * The daily and weekly prize draws.
 *
 * ============================================================================
 * THIS LIVES IN THE REALTIME SERVICE BECAUSE IT MUST RUN WITH NOBODY WATCHING.
 * ============================================================================
 *
 * A draw that only happens when someone loads a page is not a draw on a
 * schedule — it is a draw that fires late, or twice, or never on a quiet
 * Tuesday. This process is already always-on for Crash and the poker tables, so
 * it is the natural home for anything with a clock.
 *
 * The tick is once a minute rather than a timer set to the exact close time: a
 * long `setTimeout` does not survive a deploy, and clock drift over a week is
 * real. Polling a timestamp is boring and correct.
 */

const TICK_MS = 60_000;

let timer = null;

/* -------------------------------------------------------------------------- */
/* Opening                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Opens a draw of the given kind if none is open.
 *
 * The seed is committed HERE, before the window starts and therefore before
 * anybody has wagered a single token into it. Its hash goes out to every
 * connected client immediately; the seed itself is published at the draw.
 */
async function ensureOpen(kind) {
  const config = SWEEPSTAKES[kind];
  if (!config) return null;

  const [existing] = await sql`
    select * from sweepstakes where kind = ${kind} and state = 'open' limit 1
  `;
  if (existing) return existing;

  const serverSeed = newServerSeed();

  // Chained like Crash: this draw's client seed is the previous draw's revealed
  // server seed, so the house cannot pick a seed once it can see who has
  // entered and how many tickets they hold.
  const [previous] = await sql`
    select server_seed, nonce from sweepstakes
     where kind = ${kind} and state = 'drawn'
     order by drawn_at desc limit 1
  `;

  const clientSeed = previous?.server_seed ?? `boardwalk-${kind}-genesis`;
  const nonce = previous ? Number(previous.nonce) + 1 : 1;

  const opensAt = new Date();
  const closesAt = new Date(opensAt.getTime() + config.windowMs);

  try {
    const [created] = await sql`
      insert into sweepstakes
        (kind, opens_at, closes_at, server_seed, server_seed_hash, client_seed, nonce, prize_pool, state)
      values
        (${kind}, ${opensAt}, ${closesAt}, ${serverSeed}, ${hashServerSeed(serverSeed)},
         ${clientSeed}, ${nonce}, ${config.prizePool}, 'open')
      returning *
    `;
    console.log(`[sweepstakes] opened ${kind}, closes ${closesAt.toISOString()}`);
    return created;
  } catch {
    // The partial unique index on (kind) where state='open'. Another tick — or
    // another container — got there first, which is exactly what the index is
    // for.
    const [row] = await sql`
      select * from sweepstakes where kind = ${kind} and state = 'open' limit 1
    `;
    return row;
  }
}

/* -------------------------------------------------------------------------- */
/* Drawing                                                                     */
/* -------------------------------------------------------------------------- */

async function drawIfDue(kind) {
  const config = SWEEPSTAKES[kind];

  const [due] = await sql`
    select * from sweepstakes
     where kind = ${kind} and state = 'open' and closes_at <= now()
     limit 1
  `;
  if (!due) return;

  // Tickets are DERIVED from the bet history over the window rather than read
  // from a counter — see the comment on the `sweepstakes` table. One player
  // per row, whatever they played.
  const rows = await sql`
    select b.user_id, u.display_name, u.total_wagered, u.level_override,
           coalesce(sum(b.stake), 0) as wagered
      from bets b
      join users u on u.id = b.user_id
     where b.created_at >= ${due.opens_at} and b.created_at < ${due.closes_at}
       and not u.banned
     group by b.user_id, u.display_name, u.total_wagered, u.level_override
  `;

  const entries = rows
    // LEVEL 2 TO ENTER. The pool is a fixed payout from the house, so without a
    // floor the obvious attack is fifty fresh accounts each holding a ticket.
    .filter((row) => hasUnlock(Number(row.total_wagered), "sweepstakes", row.level_override))
    .map((row) => ({
      userId: row.user_id,
      username: row.display_name,
      wagered: Number(row.wagered),
      tickets: ticketsFor(Number(row.wagered)),
    }))
    .filter((entry) => entry.tickets > 0);

  const places = config.splits.length;
  // One float per place. Drawn from the seed committed when the window opened.
  const rolls = floats(due.server_seed, due.client_seed, Number(due.nonce), places);

  const winners = drawWinners(entries, rolls, places);
  const prizes = splitPrizes(Number(due.prize_pool), config.splits, winners.length);

  const paid = winners.map((winner, index) => ({
    userId: winner.userId,
    username: winner.username,
    tickets: winner.tickets,
    place: winner.place,
    prize: prizes[index] ?? 0,
  }));

  try {
    await sql.begin(async (tx) => {
      for (const winner of paid) {
        if (winner.prize > 0) {
          await credit(tx, winner.userId, winner.prize, "bonus", {
            note: `${config.label} — place ${winner.place}`,
          });
        }
      }

      await tx`
        update sweepstakes
           set state = 'drawn',
               drawn_at = now(),
               winners = ${tx.json(paid)},
               entrant_count = ${entries.length},
               ticket_count = ${entries.reduce((sum, e) => sum + e.tickets, 0)}
         where id = ${due.id}
      `;
    });
  } catch (error) {
    console.error(`[sweepstakes] ${kind} draw failed`, error);
    // Leave it open. The next tick retries rather than silently skipping a
    // whole period's prizes, and the unique index stops a second window opening
    // underneath it in the meantime.
    return;
  }

  console.log(
    `[sweepstakes] ${kind} drawn: ${entries.length} entrants, ${paid.length} winners`,
  );

  // Everyone on the site sees it land, whichever page they are on.
  broadcast("lobby", {
    t: "sweepstakes:drawn",
    kind,
    label: config.label,
    winners: paid,
    prizePool: Number(due.prize_pool),
    entrantCount: entries.length,
    // The reveal: this opens the commitment published when the window opened,
    // and becomes the next draw's client seed.
    serverSeed: due.server_seed,
    serverSeedHash: due.server_seed_hash,
    clientSeed: due.client_seed,
    nonce: Number(due.nonce),
  });

  // Straight into the next window, so there is never a gap in which wagering
  // counts toward nothing.
  await ensureOpen(kind);
  await announce();
}

/* -------------------------------------------------------------------------- */
/* Broadcast                                                                   */
/* -------------------------------------------------------------------------- */

/** Pushes the open draws to the lobby, so the header countdown stays honest. */
async function announce() {
  const open = await sql`
    select id, kind, closes_at, prize_pool, server_seed_hash
      from sweepstakes where state = 'open'
  `;

  broadcast("lobby", {
    t: "sweepstakes:open",
    draws: open.map((draw) => ({
      id: draw.id,
      kind: draw.kind,
      label: SWEEPSTAKES[draw.kind]?.label ?? draw.kind,
      closesAt: draw.closes_at,
      prizePool: Number(draw.prize_pool),
      serverSeedHash: draw.server_seed_hash,
    })),
  });
}

export async function openDraws() {
  const rows = await sql`
    select id, kind, closes_at, prize_pool, server_seed_hash
      from sweepstakes where state = 'open'
  `;
  return rows.map((draw) => ({
    id: draw.id,
    kind: draw.kind,
    label: SWEEPSTAKES[draw.kind]?.label ?? draw.kind,
    closesAt: draw.closes_at,
    prizePool: Number(draw.prize_pool),
    serverSeedHash: draw.server_seed_hash,
  }));
}

/* -------------------------------------------------------------------------- */
/* Boot                                                                        */
/* -------------------------------------------------------------------------- */

async function tick() {
  try {
    for (const kind of Object.keys(SWEEPSTAKES)) {
      await ensureOpen(kind);
      await drawIfDue(kind);
    }
  } catch (error) {
    // Never let a bad tick kill the interval — a database blip must not stop
    // every future draw until someone notices and restarts the container.
    console.error("[sweepstakes] tick failed", error);
  }
}

export async function start() {
  await tick();
  timer = setInterval(tick, TICK_MS);
  console.log("[sweepstakes] scheduler running");
}

export function stop() {
  clearInterval(timer);
}

export function stats() {
  return { tickMs: TICK_MS };
}
