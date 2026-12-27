import "server-only";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import { env } from "@/lib/env";
import * as schema from "./schema";

/**
 * One pooled connection, cached across hot reloads. Without the global cache
 * Next opens a fresh pool on every edit in development and exhausts Postgres'
 * connection limit within a few minutes of editing a game.
 */
const globalForDb = globalThis as unknown as {
  casinoSql?: ReturnType<typeof postgres>;
};

const client =
  globalForDb.casinoSql ??
  postgres(env.databaseUrl, {
    max: env.isProduction ? 12 : 4,
    idle_timeout: 20,
  });

if (!env.isProduction) globalForDb.casinoSql = client;

export const db = drizzle(client, { schema });
export { schema };
export type Db = typeof db;

/**
 * ============================================================================
 * NEVER INTERPOLATE A `Date` INTO A RAW `sql` TEMPLATE. PASS `.toISOString()`
 * AND CAST IT.
 * ============================================================================
 *
 *   BAD:   sql`where created_at > ${since}`
 *   GOOD:  sql`where created_at > ${since.toISOString()}::timestamptz`
 *
 * Drizzle's query BUILDER (`gte(bets.createdAt, since)`) handles Dates fine —
 * it knows the column type and encodes accordingly. A raw `sql` template does
 * not: drizzle hands the parameters to postgres.js via `unsafe()`, which does
 * no type inference, and the driver throws
 *
 *   TypeError: The "string" argument must be of type string or an instance of
 *   Buffer or ArrayBuffer. Received an instance of Date
 *
 * Which is not a helpful error, does not name the query, and surfaces as a
 * generic "Failed query" 500. Three pages shipped with this — the leaderboard,
 * the rewards API and the username-change cooldown — and all three simply
 * failed to load with nothing in the UI to explain why.
 *
 * The explicit `::timestamptz` cast matters too: without it Postgres has to
 * infer the type of a bare string parameter, which it will sometimes get wrong
 * in a comparison against a `timestamptz` column.
 */
