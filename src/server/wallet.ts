import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { activeRounds, seedPairs, transactions, users, type User } from "@/db/schema";
import { DAILY_BONUS, DAILY_BONUS_CEILING } from "@shared/chips.mjs";
import { hashServerSeed, newClientSeed, newServerSeed } from "@shared/fair.mjs";

/**
 * The wallet.
 *
 * ============================================================================
 * EVERY MOVEMENT OF CHIPS IN THIS PRODUCT GOES THROUGH THIS FILE.
 * ============================================================================
 *
 * Games do not touch balances. Routes do not touch balances. The realtime
 * service has its own copy of these rules (realtime/wallet.mjs) because it runs
 * in a separate process and cannot import server-only code — that duplication is
 * the one exception, and it is called out there too.
 *
 * The invariant: `users.balance` and the sum of that user's `transactions.amount`
 * are equal, always, and the two are only ever written in the same database
 * transaction. `/manage/reconcile` is what proves it.
 */

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/* -------------------------------------------------------------------------- */
/* Movement                                                                    */
/* -------------------------------------------------------------------------- */

export class InsufficientFunds extends Error {
  constructor() {
    super("insufficient balance");
    this.name = "InsufficientFunds";
  }
}

/** The seeds can't be used or revealed right now. `game` is the unfinished round, if any. */
export class SeedsInUse extends Error {
  constructor(readonly game: string | null) {
    super("seeds in use");
    this.name = "SeedsInUse";
  }
}

/**
 * Debits a player, refusing to go negative.
 *
 * ============================================================================
 * THE BALANCE CHECK IS IN THE UPDATE'S WHERE CLAUSE. THAT IS THE WHOLE POINT.
 * ============================================================================
 *
 * The obvious implementation reads the balance, compares it in JavaScript, then
 * writes the new one. Two requests that interleave between the read and the
 * write both see the old balance and both pass the check — so a player with
 * 100 chips can place two 100-chip bets, which is free money and is trivially
 * reachable by double-clicking a bet button on a slow connection.
 *
 * `where balance >= amount` makes the check and the write one atomic statement.
 * If the row does not match, nothing is updated, no row comes back, and the
 * caller gets InsufficientFunds. There is no window.
 */
export async function debit(
  tx: Tx,
  userId: string,
  amount: number,
  kind: string,
  options: { betId?: string; note?: string; actorId?: string } = {},
): Promise<number> {
  if (amount < 0) throw new Error("debit amount must be positive");
  if (amount === 0) {
    const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, userId));
    return row.balance;
  }

  const [updated] = await tx
    .update(users)
    .set({ balance: sql`${users.balance} - ${amount}` })
    .where(sql`${users.id} = ${userId} and ${users.balance} >= ${amount}`)
    .returning({ balance: users.balance });

  if (!updated) throw new InsufficientFunds();

  await tx.insert(transactions).values({
    userId,
    kind,
    amount: -amount,
    balanceAfter: updated.balance,
    betId: options.betId ?? null,
    actorId: options.actorId ?? null,
    note: options.note ?? null,
  });

  return updated.balance;
}

/** Credits a player. No ceiling — this is play money and there is nothing to launder. */
export async function credit(
  tx: Tx,
  userId: string,
  amount: number,
  kind: string,
  options: { betId?: string; note?: string; actorId?: string } = {},
): Promise<number> {
  if (amount < 0) throw new Error("credit amount must be positive");
  if (amount === 0) {
    const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, userId));
    return row.balance;
  }

  const [updated] = await tx
    .update(users)
    .set({ balance: sql`${users.balance} + ${amount}` })
    .where(eq(users.id, userId))
    .returning({ balance: users.balance });

  await tx.insert(transactions).values({
    userId,
    kind,
    amount,
    balanceAfter: updated.balance,
    betId: options.betId ?? null,
    actorId: options.actorId ?? null,
    note: options.note ?? null,
  });

  return updated.balance;
}

/**
 * An operator moving chips by hand. Signed: negative takes them away.
 *
 * Always carries an `actorId`, so the audit trail can answer "who did this"
 * without joining anything. An adjustment with no actor is a bug, not a
 * convenience.
 */
export async function adjust(
  userId: string,
  amount: number,
  actorId: string,
  note: string,
): Promise<number> {
  return db.transaction(async (tx) => {
    if (amount >= 0) return credit(tx, userId, amount, "adjustment", { actorId, note });

    // An operator taking chips off someone can take them to zero but not past
    // it: a negative balance is not a state any of the game code expects, and
    // "your balance is -400" is not a punishment anyone designed.
    const [row] = await tx.select({ balance: users.balance }).from(users).where(eq(users.id, userId));
    const take = Math.min(Math.abs(amount), row.balance);
    return debit(tx, userId, take, "adjustment", { actorId, note });
  });
}

/* -------------------------------------------------------------------------- */
/* Daily bonus                                                                 */
/* -------------------------------------------------------------------------- */

export type BonusResult =
  | { ok: true; amount: number; balance: number }
  | { ok: false; reason: "too-soon" | "too-rich"; nextAt?: Date };

/**
 * The top-up for players who have gone bust.
 *
 * Two gates: once every 24 hours, and only below a balance ceiling. Without the
 * ceiling it becomes a slow income stream that everybody farms and nobody
 * gambles; without the timer it is an infinite chip button.
 */
export async function claimDailyBonus(user: User): Promise<BonusResult> {
  if (user.balance >= DAILY_BONUS_CEILING) return { ok: false, reason: "too-rich" };

  const now = Date.now();
  const last = user.lastBonusAt?.getTime() ?? 0;
  if (now - last < 86_400_000) {
    return { ok: false, reason: "too-soon", nextAt: new Date(last + 86_400_000) };
  }

  return db.transaction(async (tx) => {
    // Re-check inside the transaction against the row, not the (possibly stale)
    // `user` object the caller passed in. Two tabs clicking the button at once
    // would otherwise both pass the check above.
    const [claimed] = await tx
      .update(users)
      .set({ lastBonusAt: new Date() })
      .where(
        sql`${users.id} = ${user.id}
            and ${users.balance} < ${DAILY_BONUS_CEILING}
            and (${users.lastBonusAt} is null or ${users.lastBonusAt} < now() - interval '24 hours')`,
      )
      .returning({ id: users.id });

    if (!claimed) return { ok: false, reason: "too-soon" as const };

    const balance = await credit(tx, user.id, DAILY_BONUS, "bonus", { note: "Daily bonus" });
    return { ok: true as const, amount: DAILY_BONUS, balance };
  });
}

/* -------------------------------------------------------------------------- */
/* Seeds                                                                       */
/* -------------------------------------------------------------------------- */

/**
 * The player's active seed pair, created on demand.
 *
 * Accounts made before this existed, or whose pair was rotated by an operator,
 * would otherwise be unable to bet at all.
 */
export async function activeSeedPair(userId: string) {
  const [existing] = await db
    .select()
    .from(seedPairs)
    .where(sql`${seedPairs.userId} = ${userId} and ${seedPairs.active}`)
    .limit(1);

  if (existing) return existing;

  const serverSeed = newServerSeed();
  const [created] = await db
    .insert(seedPairs)
    .values({
      userId,
      serverSeed,
      serverSeedHash: hashServerSeed(serverSeed),
      clientSeed: newClientSeed(),
    })
    .returning();

  return created;
}

/**
 * Rotates the seed pair, revealing the old server seed.
 *
 * ============================================================================
 * THE REVEAL IS THE PRODUCT. DO NOT MAKE IT CONDITIONAL.
 * ============================================================================
 *
 * The old `serverSeed` becomes public the moment it stops being used, so every
 * bet made under it can be replayed and checked. A rotation that did not reveal
 * would leave the commitment permanently unopened, and the whole scheme would
 * be a hash nobody can ever check against anything.
 */
export async function rotateSeedPair(userId: string, clientSeed?: string) {
  return db.transaction(async (tx) => {
    const retired = await tx
      .update(seedPairs)
      .set({ active: false, revealedAt: new Date() })
      .where(sql`${seedPairs.userId} = ${userId} and ${seedPairs.active}`)
      .returning({ id: seedPairs.id });

    // The old seed decides every card still to come in an unfinished round. Revealing it now
    // would show the player the rest of the deck. Checked after the update on purpose: that
    // holds the row `reserveNonce` needs, so a round can't start in between.
    for (const pair of retired) {
      const [open] = await tx
        .select({ game: activeRounds.game })
        .from(activeRounds)
        .where(eq(activeRounds.seedPairId, pair.id))
        .limit(1);
      if (open) throw new SeedsInUse(open.game);
    }

    const serverSeed = newServerSeed();
    const [created] = await tx
      .insert(seedPairs)
      .values({
        userId,
        serverSeed,
        serverSeedHash: hashServerSeed(serverSeed),
        clientSeed: clientSeed?.trim().slice(0, 64) || newClientSeed(),
      })
      .returning();

    return created;
  });
}

/**
 * The next nonce for a seed pair, reserved atomically.
 *
 * `nonce = nonce + 1 ... returning` takes a row lock, so two bets placed at the
 * same instant get 7 and 8 rather than both getting 7. Two bets on the same
 * nonce would produce IDENTICAL results from identical seeds — which a player
 * running two tabs would find within a minute and could then use to see a
 * result on a small bet before repeating it on a large one.
 */
export async function reserveNonce(tx: Tx, seedPairId: string): Promise<number> {
  const [row] = await tx
    .update(seedPairs)
    .set({ nonce: sql`${seedPairs.nonce} + 1` })
    // Only while it's active. A pair that was rotated a moment ago is public knowledge.
    .where(and(eq(seedPairs.id, seedPairId), eq(seedPairs.active, true)))
    .returning({ nonce: seedPairs.nonce });

  if (!row) throw new SeedsInUse(null);
  return row.nonce;
}
