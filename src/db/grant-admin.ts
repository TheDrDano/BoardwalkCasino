import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";

import * as schema from "./schema";
import { users } from "./schema";

config({ path: ".env.local", quiet: true });
config({ path: ".env", quiet: true });

/**
 * Grants a role from the command line.
 *
 *   docker compose run --rm casino-migrate npm run admin:grant -- <username> owner
 *
 * ============================================================================
 * THERE IS NO UI FOR THIS, AND THERE SHOULD NOT BE.
 * ============================================================================
 *
 * The operator panel can ban, mute, adjust chips and toggle games — but it
 * cannot promote anyone, including itself. Role escalation through the web is
 * how one compromised admin session becomes permanent ownership of the estate.
 * Promotion requires a shell on the host, which is a boundary Cloudflare Access
 * and a stolen cookie do not cross.
 */

const url = process.env.DATABASE_URL ?? "postgres://casino:casino@localhost:5434/casino";

const ROLES = ["player", "mod", "admin", "owner"] as const;

async function main() {
  const [username, role = "admin"] = process.argv.slice(2);

  if (!username) {
    console.error("usage: npm run admin:grant -- <username> [player|mod|admin|owner]");
    process.exit(1);
  }

  if (!ROLES.includes(role as (typeof ROLES)[number])) {
    console.error(`role must be one of: ${ROLES.join(", ")}`);
    process.exit(1);
  }

  const client = postgres(url, { max: 1 });
  const db = drizzle(client, { schema });

  const [updated] = await db
    .update(users)
    .set({ role })
    .where(eq(users.username, username.trim().toLowerCase()))
    .returning({ username: users.username, role: users.role });

  if (!updated) {
    console.error(`no such user: ${username}`);
    await client.end();
    process.exit(1);
  }

  console.log(`${updated.username} is now ${updated.role}`);
  await client.end();
}

main().catch((error) => {
  console.error("failed:", error);
  process.exit(1);
});
