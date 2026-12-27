import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

const url = process.env.DATABASE_URL ?? "postgres://casino:casino@localhost:5434/casino";

async function main() {
  // `max: 1` — migrations run on a single connection, in order. A pool would
  // let two files apply concurrently against the same schema.
  const client = postgres(url, { max: 1 });
  const db = drizzle(client);

  console.log("[migrate] applying…");
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("[migrate] up to date");

  await client.end();
}

main().catch((error) => {
  console.error("[migrate] FAILED:", error);
  process.exit(1);
});
