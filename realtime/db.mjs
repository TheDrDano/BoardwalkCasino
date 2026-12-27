import postgres from "postgres";

/**
 * The realtime service's database handle.
 *
 * ============================================================================
 * WHY THIS PROCESS EXISTS SEPARATELY FROM THE NEXT APP
 * ============================================================================
 *
 * Next's standalone output runs `server.js` and nothing else. Wrapping it in a
 * custom server to bolt on a WebSocket listener is possible and is a known
 * source of "works in dev, breaks in the container" — the standalone bundle
 * traces only what Next itself imports, so the WS half quietly loses its
 * dependencies at build time.
 *
 * Running the realtime engine as its own plain-Node process instead buys:
 *
 *   - no build step at all for the game loops, so a poker rule change is an
 *     edit and a restart;
 *   - a crash in the crash loop cannot take the website down with it;
 *   - Caddy already does path-split routing (see the BOTS block in the
 *     estate's Caddyfile), so `/ws` going to :3031 and everything else to :3030
 *     is a pattern already in use here.
 *
 * The cost is that this process cannot import `src/server/*` — that code is
 * TypeScript and marked `server-only` for Next. `wallet.mjs` is therefore a
 * SECOND implementation of the chip-movement rules. That duplication is the
 * single biggest liability in this product and is called out at the top of that
 * file.
 */

const url = process.env.DATABASE_URL ?? "postgres://casino:casino@localhost:5434/casino";

export const sql = postgres(url, {
  max: Number(process.env.REALTIME_DB_POOL ?? 10),
  idle_timeout: 20,
  // The game loops run forever and hold no long transactions; a connection that
  // has gone stale behind a restarted Postgres should be replaced rather than
  // retried against.
  connection: { application_name: "casino-realtime" },
});

/** Liveness of the pool, for /health/ready. Cheap, and touches no game tables. */
export async function pingDb() {
  const started = Date.now();
  await sql`select 1`;
  return Date.now() - started;
}

/**
 * `sql.begin`, tried again when Postgres breaks a deadlock.
 *
 * For writes that must not be lost because the state in memory has already moved on, such as
 * paying a stack back to a player who has left the table.
 */
export async function persist(work) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await sql.begin(work);
    } catch (error) {
      const again = error.code === "40P01" || error.code === "40001";
      if (!again || attempt >= 5) throw error;
    }
  }
}
