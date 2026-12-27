import "server-only";

import { eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { bannedEmails } from "@/db/schema";

/**
 * Addresses that may not make a new account.
 *
 * ============================================================================
 * NORMALISED, BECAUSE `+tag` IS THE FIRST THING ANYONE TRIES.
 * ============================================================================
 *
 * Blocking `someone@gmail.com` and nothing else stops a person for about ten
 * seconds: `someone+2@gmail.com` reaches the same inbox and looks like a
 * different address to a plain comparison. Stripping the tag before matching
 * costs nothing and closes the obvious hole.
 *
 * WHAT THIS DELIBERATELY DOES NOT DO: strip dots. Gmail ignores them, so
 * `s.o@gmail.com` and `so@gmail.com` are the same inbox there — but they are
 * genuinely different addresses nearly everywhere else, and merging them would
 * block strangers who share a block with somebody. A provider-specific rule
 * dressed up as a general one is how a ban catches the wrong person.
 *
 * It is not airtight and cannot be: anyone can get another address. It raises
 * the cost from nothing to something, which is all an email block ever does.
 */

/** Lowercased, with any `+tag` removed from the local part. */
export function normaliseEmail(address: string): string {
  const value = String(address).trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at <= 0) return value;

  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const plus = local.indexOf("+");

  return `${plus === -1 ? local : local.slice(0, plus)}@${domain}`;
}

/** The domain part, written the way the blocklist stores a domain rule. */
function domainOf(address: string): string | null {
  const at = address.lastIndexOf("@");
  return at > 0 ? `@${address.slice(at + 1)}` : null;
}

/**
 * Is this address blocked, by itself or by its domain?
 *
 * @returns the reason, or null if it may sign up.
 */
export async function emailBlocked(address: string): Promise<string | null> {
  const value = normaliseEmail(address);
  const domain = domainOf(value);

  const candidates = domain ? [value, domain] : [value];

  const rows = await db
    .select({ value: bannedEmails.value, reason: bannedEmails.reason })
    .from(bannedEmails)
    .where(inArray(bannedEmails.value, candidates));

  if (rows.length === 0) return null;

  // An address-specific rule is more informative than a domain-wide one, so
  // prefer it when both match.
  const exact = rows.find((row) => row.value === value);
  return (exact ?? rows[0]).reason ?? "blocked";
}

export async function blockEmail(
  address: string,
  reason: string | null,
  actorId: string,
): Promise<void> {
  const raw = String(address).trim().toLowerCase();
  if (!raw) return;

  // A leading @ means the operator is blocking a whole domain on purpose.
  const value = raw.startsWith("@") ? raw : normaliseEmail(raw);

  await db
    .insert(bannedEmails)
    .values({ value, original: raw, reason, createdBy: actorId })
    .onConflictDoUpdate({
      target: bannedEmails.value,
      set: { reason, createdBy: actorId, createdAt: new Date() },
    });
}

export async function unblockEmail(value: string): Promise<void> {
  await db.delete(bannedEmails).where(eq(bannedEmails.value, value));
}
