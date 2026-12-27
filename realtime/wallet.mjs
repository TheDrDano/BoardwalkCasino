import { sql } from "./db.mjs";

/**
 * Chip movement for the realtime service.
 *
 * ============================================================================
 * THIS IS A SECOND IMPLEMENTATION OF src/server/wallet.ts. READ BOTH BEFORE
 * CHANGING EITHER.
 * ============================================================================
 *
 * The realtime engine is a separate process running plain Node with no build
 * step, so it cannot import the Next app's `server-only` TypeScript. The rules
 * that move chips therefore exist twice, and the estate has been bitten by
 * exactly this shape before — ShopSmallUS has the same table defined by two
 * `CREATE TABLE IF NOT EXISTS` statements in two files, kept in step by hand.
 *
 * What keeps these two honest is that they are small, they are both here, and
 * they enforce the same two invariants:
 *
 *   1. A debit's balance check lives in the UPDATE's WHERE clause, never in
 *      JavaScript. Read-then-write lets two concurrent bets both pass.
 *   2. Every movement writes a `transactions` row in the SAME database
 *      transaction as the balance change.
 *
 * If a third caller ever needs these rules, extract them into a shared .mjs and
 * have the TypeScript side import it, the way shared/fair.mjs already works.
 */

export class InsufficientFunds extends Error {
  constructor() {
    super("insufficient balance");
    this.name = "InsufficientFunds";
  }
}

/**
 * Takes chips off a player. Throws InsufficientFunds if they do not have them.
 *
 * `tx` is a postgres.js transaction handle — every caller here is already
 * inside one, because a bet that debits without recording why is worse than a
 * bet that fails.
 */
export async function debit(tx, userId, amount, kind, { betId = null, note = null, actorId = null } = {}) {
  if (amount < 0) throw new Error("debit amount must be positive");
  if (amount === 0) {
    const [row] = await tx`select balance from users where id = ${userId}`;
    return Number(row.balance);
  }

  const rows = await tx`
    update users
       set balance = balance - ${amount}
     where id = ${userId}
       and balance >= ${amount}
    returning balance
  `;

  if (rows.length === 0) throw new InsufficientFunds();
  const balance = Number(rows[0].balance);

  await tx`
    insert into transactions (user_id, kind, amount, balance_after, bet_id, actor_id, note)
    values (${userId}, ${kind}, ${-amount}, ${balance}, ${betId}, ${actorId}, ${note})
  `;

  return balance;
}

/** Gives chips to a player. */
export async function credit(tx, userId, amount, kind, { betId = null, note = null, actorId = null } = {}) {
  if (amount < 0) throw new Error("credit amount must be positive");
  if (amount === 0) {
    const [row] = await tx`select balance from users where id = ${userId}`;
    return Number(row.balance);
  }

  const rows = await tx`
    update users
       set balance = balance + ${amount}
     where id = ${userId}
    returning balance
  `;

  const balance = Number(rows[0].balance);

  await tx`
    insert into transactions (user_id, kind, amount, balance_after, bet_id, actor_id, note)
    values (${userId}, ${kind}, ${amount}, ${balance}, ${betId}, ${actorId}, ${note})
  `;

  return balance;
}

/**
 * Records a settled multiplayer bet and updates the player's lifetime counters.
 *
 * Mirrors `bumpStats` in src/server/play.ts, including using `greatest()` in SQL
 * rather than read-modify-write, so a player betting in two games at once
 * cannot lose one update to the other.
 */
export async function recordBet(
  tx,
  { userId, game, stake, multiplier, payout, detail, roundId = null },
) {
  const profit = payout - stake;

  const [bet] = await tx`
    insert into bets (user_id, game, stake, multiplier, payout, profit, detail, round_id)
    values (${userId}, ${game}, ${stake}, ${multiplier}, ${payout}, ${profit},
            ${tx.json(detail)}, ${roundId})
    returning id
  `;

  await tx`
    update users
       set total_wagered      = total_wagered + ${stake},
           total_won          = total_won + ${payout},
           bet_count          = bet_count + 1,
           biggest_win        = greatest(biggest_win, ${profit}),
           biggest_multiplier = greatest(biggest_multiplier, ${multiplier}),
           last_seen_at       = now()
     where id = ${userId}
  `;

  return bet.id;
}
