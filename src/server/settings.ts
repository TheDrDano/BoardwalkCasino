import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/db";
import { settings } from "@/db/schema";

/**
 * Operator switches that have to work without a deploy.
 *
 * ============================================================================
 * READ ON EVERY CALL, NOT CACHED.
 * ============================================================================
 *
 * These exist for the moment something is going wrong: an abuse report, a
 * pattern in the watchdog, a host under load. A switch that takes thirty
 * seconds to take effect because of a cache is a switch that gets pressed
 * repeatedly by somebody who cannot tell whether it worked.
 *
 * It is one indexed primary-key lookup. That is affordable on the paths this
 * guards, which are opening a browser and the router's session check — neither
 * is a hot loop.
 */

/** Browsers are stopped: no new sessions, and existing ones stop working. */
export const BROWSERS_PAUSED = "browsers.paused";

export async function getFlag(key: string): Promise<boolean> {
  const [row] = await db
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);

  return row?.value === "on";
}

export async function setFlag(key: string, on: boolean, actorId: string): Promise<void> {
  await db
    .insert(settings)
    .values({ key, value: on ? "on" : "off", updatedBy: actorId, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: on ? "on" : "off", updatedBy: actorId, updatedAt: new Date() },
    });
}

/** For the panel: the switch and who last touched it. */
export async function flagState(key: string) {
  const [row] = await db
    .select({ value: settings.value, updatedAt: settings.updatedAt, updatedBy: settings.updatedBy })
    .from(settings)
    .where(eq(settings.key, key))
    .limit(1);

  return { on: row?.value === "on", updatedAt: row?.updatedAt ?? null, updatedBy: row?.updatedBy ?? null };
}
