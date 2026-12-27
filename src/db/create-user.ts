import { config } from "dotenv";
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";

import * as schema from "./schema";
import { seedPairs, transactions, users } from "./schema";
import { STARTING_BALANCE } from "../../shared/chips.mjs";
import { hashServerSeed, newClientSeed, newServerSeed } from "../../shared/fair.mjs";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

/**
 * Creates an account from the command line.
 *
 *   npm run user:create -- <username> <password> [email] [role]
 *
 * ============================================================================
 * THE BOOTSTRAP PATH, AND THE LOCKOUT ESCAPE.
 * ============================================================================
 *
 * An owner can now grant roles from the operator panel (see `setRole` in
 * src/server/admin.ts), but that only works once a first owner exists — and it
 * stops working entirely if every owner account is lost. This script is both
 * ends of that: it makes the first owner, and it makes a new one when the panel
 * can no longer help. It requires a shell on the host, which is a boundary a
 * stolen cookie does not cross.
 *
 * ============================================================================
 * IT DUPLICATES THE SIGNUP TRANSACTION FROM src/server/auth.ts, ON PURPOSE.
 * ============================================================================
 *
 * `registerUser` cannot be imported here: src/server/auth.ts imports
 * `server-only`, which throws outside a React Server Component, and
 * `next/headers`, which has no meaning in a plain script.
 *
 * What matters is that the same three rows are written in one transaction — the
 * account, its opening ledger entry, and its first seed pair. An account
 * without a seed pair cannot place a bet; a balance without a matching ledger
 * row breaks reconciliation from the very first row. Keep this in step with
 * `registerUser`, and prefer `/admin` for anything that is not a bootstrap.
 */

const url = process.env.DATABASE_URL ?? "postgres://casino:casino@localhost:5434/casino";

const ROLES = ["player", "mod", "admin", "owner"] as const;
const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

async function main() {
  const [rawUsername, password, email, role = "player"] = process.argv.slice(2);

  if (!rawUsername || !password) {
    console.error("usage: npm run user:create -- <username> <password> [email] [role]");
    process.exit(1);
  }

  const username = rawUsername.trim().toLowerCase();

  if (!USERNAME_PATTERN.test(username)) {
    console.error("username must be 3-20 characters: lowercase letters, numbers, underscore");
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("password must be at least 8 characters");
    process.exit(1);
  }
  if (!ROLES.includes(role as (typeof ROLES)[number])) {
    console.error(`role must be one of: ${ROLES.join(", ")}`);
    process.exit(1);
  }

  const client = postgres(url, { max: 1 });
  const db = drizzle(client, { schema });

  const [existing] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  // Re-running with a different password is a deliberate recovery path: a lost
  // owner password should not require deleting the account and its history.
  if (existing) {
    const passwordHash = await bcrypt.hash(password, 12);
    await db
      .update(users)
      .set({ passwordHash, role, email: email?.trim().toLowerCase() || null })
      .where(eq(users.id, existing.id));

    console.log(`updated existing user ${username}: password reset, role ${role}`);
    await client.end();
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const avatarHue =
    Number.parseInt(createHash("sha256").update(username).digest("hex").slice(0, 4), 16) % 360;

  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({
        username,
        displayName: rawUsername.trim(),
        email: email?.trim().toLowerCase() || null,
        passwordHash,
        role,
        balance: STARTING_BALANCE,
        avatarHue,
      })
      .returning();

    await tx.insert(transactions).values({
      userId: created.id,
      kind: "signup",
      amount: STARTING_BALANCE,
      balanceAfter: STARTING_BALANCE,
      note: "Welcome bonus",
    });

    const serverSeed = newServerSeed();
    await tx.insert(seedPairs).values({
      userId: created.id,
      serverSeed,
      serverSeedHash: hashServerSeed(serverSeed),
      clientSeed: newClientSeed(),
    });
  });

  // Left over from when 1 chip was 100 credits. Since the whole-token rescale
  // the divisor made this report a fiftieth of the real opening balance.
  console.log(`created ${username} as ${role} with ${STARTING_BALANCE.toLocaleString("en-US")} tokens`);
  await client.end();
}

main().catch((error) => {
  console.error("failed:", error);
  process.exit(1);
});
