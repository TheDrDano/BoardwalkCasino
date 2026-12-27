import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";

import { GAMES } from "../lib/games";
import * as schema from "./schema";
import { blackjackTables, gameConfigs, pokerTables } from "./schema";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

/**
 * Seeds the operator-facing catalogue: one `game_configs` row per game, plus the
 * default poker and blackjack tables.
 *
 * ============================================================================
 * THIS IS IDEMPOTENT AND RUNS ON EVERY DEPLOY.
 * ============================================================================
 *
 * `src/server/play.ts` treats a missing `game_configs` row as "game disabled"
 * rather than defaulting it, so a game added to the catalogue without a row
 * here is unplayable. Running the seed on every deploy — right after the
 * migration, in the same container — is what keeps those two in step without
 * anyone remembering to.
 *
 * It uses `on conflict do nothing` on purpose: an operator who has raised a
 * game's limits or disabled it in the panel must not have that reverted by the
 * next deploy. New games get rows; existing rows are left exactly as the
 * operator set them.
 */

const url = process.env.DATABASE_URL ?? "postgres://casino:casino@localhost:5434/casino";

/** Per-game defaults. Anything not listed uses the fallback below. */
const OVERRIDES: Record<string, { minBet?: number; maxBet?: number; houseEdgeBp?: number }> = {
  // Keno's edge is baked into its paytable, not applied by the engine.
  keno: { houseEdgeBp: 0 },
  // So is Plinko's, Slots', Scratch's, Roulette's, Baccarat's, Sic Bo's and
  // Video Poker's — each carries the edge in its own payout table, and applying
  // houseEdgeBp on top would charge it twice.
  plinko: { houseEdgeBp: 0 },
  slots: { houseEdgeBp: 0 },
  scratch: { houseEdgeBp: 0 },
  roulette: { houseEdgeBp: 0 },
  baccarat: { houseEdgeBp: 0 },
  sicbo: { houseEdgeBp: 0 },
  "video-poker": { houseEdgeBp: 0 },
  war: { houseEdgeBp: 0 },
  blackjack: { houseEdgeBp: 0 },

  // Limbo can pay a million times the stake, so its ceiling is lower.
  limbo: { maxBet: 10_000 },
};

const DEFAULTS = {
  // A token is the unit — see shared/chips.mjs. The floor exists so payout
  // rounding stays negligible, not for tidiness.
  minBet: 10,
  maxBet: 500_000,
  houseEdgeBp: 100, // 1%
};

async function main() {
  const client = postgres(url, { max: 1 });
  const db = drizzle(client, { schema });

  console.log("[seed] game configs…");

  for (const game of GAMES) {
    const override = OVERRIDES[game.key] ?? {};
    await db
      .insert(gameConfigs)
      .values({
        key: game.key,
        enabled: true,
        featured: game.sortOrder <= 4,
        minBet: override.minBet ?? DEFAULTS.minBet,
        maxBet: override.maxBet ?? DEFAULTS.maxBet,
        houseEdgeBp: override.houseEdgeBp ?? DEFAULTS.houseEdgeBp,
        sortOrder: game.sortOrder,
      })
      .onConflictDoNothing({ target: gameConfigs.key });
  }

  // Games that were removed keep a config row otherwise, and an operator
  // opening /manage/games would see settings for something unplayable.
  await db.delete(gameConfigs).where(
    sql`${gameConfigs.key} not in ${sql.raw("(" + GAMES.map((g) => `'${g.key}'`).join(",") + ")")}`,
  );

  console.log("[seed] poker tables…");

  // Stakes are in credits: 100 credits = 1 chip. A 1/2 table is therefore
  // 100/200, and the buy-in range is the standard 40-100 big blinds.
  const POKER = [
    { name: "Micro 1/2", smallBlind: 1, bigBlind: 2, minBuyIn: 80, maxBuyIn: 200, sortOrder: 10 },
    { name: "Low 5/10", smallBlind: 5, bigBlind: 10, minBuyIn: 400, maxBuyIn: 1_000, sortOrder: 20 },
    { name: "Mid 25/50", smallBlind: 25, bigBlind: 50, minBuyIn: 2_000, maxBuyIn: 5_000, sortOrder: 30 },
    { name: "High 100/200", smallBlind: 100, bigBlind: 200, minBuyIn: 8_000, maxBuyIn: 20_000, sortOrder: 40 },
  ];

  for (const table of POKER) {
    const [existing] = await db
      .select({ id: pokerTables.id })
      .from(pokerTables)
      .where(sql`${pokerTables.name} = ${table.name}`)
      .limit(1);

    if (!existing) {
      await db.insert(pokerTables).values({ ...table, maxSeats: 6, rakeBp: 300, rakeCap: table.bigBlind * 3 });
    }
  }

  console.log("[seed] blackjack tables…");

  const BLACKJACK = [
    { name: "Ruby 10 to 500", minBet: 10, maxBet: 500, sortOrder: 10 },
    { name: "Sapphire 50 to 5,000", minBet: 50, maxBet: 5_000, sortOrder: 20 },
    { name: "Onyx 250 to 25,000", minBet: 250, maxBet: 25_000, sortOrder: 30 },
  ];

  for (const table of BLACKJACK) {
    const [existing] = await db
      .select({ id: blackjackTables.id })
      .from(blackjackTables)
      .where(sql`${blackjackTables.name} = ${table.name}`)
      .limit(1);

    if (!existing) {
      await db.insert(blackjackTables).values({ ...table, maxSeats: 5, decks: 6 });
    }
  }

  console.log("[seed] done");
  await client.end();
}

main().catch((error) => {
  console.error("[seed] FAILED:", error);
  process.exit(1);
});
