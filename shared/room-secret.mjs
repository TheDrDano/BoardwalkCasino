import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Password hashing for CHAT ROOMS, and nothing else.
 *
 * ============================================================================
 * THIS IS NOT THE ACCOUNT PASSWORD PATH. DO NOT USE IT FOR ONE.
 * ============================================================================
 *
 * Accounts use bcrypt through `src/server/auth.ts`, which is where the real
 * threat model lives. A room password is a different thing wearing the same
 * word: it guards entry to a chat channel in a play-money arcade, it is shared
 * out loud between the people who use the room, and it protects nothing that
 * has any value on its own.
 *
 * It gets its own module because the realtime service creates these rooms and
 * has no build step -- it cannot import a `server-only` TypeScript module, and
 * pulling bcrypt into a second container to hash a channel key would be adding
 * a dependency to solve a problem node:crypto already solves.
 *
 * Scrypt with a per-room salt is the right amount of work here: it is in the
 * standard library, it is memory-hard, and it makes a stolen `chat_rooms` table
 * useless for guessing at scale. What it is NOT is interchangeable with the
 * account hash, because these two are tuned for different stakes.
 */

const KEY_LENGTH = 32;
const COST = 16_384;

/** @returns {string} `scrypt$<salt-hex>$<key-hex>` */
export function hashRoomPassword(plain) {
  const salt = randomBytes(16);
  const key = scryptSync(String(plain), salt, KEY_LENGTH, { N: COST });
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

/** Constant-time check. Returns false for a malformed or missing hash. */
export function verifyRoomPassword(plain, stored) {
  if (typeof stored !== "string") return false;

  const [scheme, saltHex, keyHex] = stored.split("$");
  if (scheme !== "scrypt" || !saltHex || !keyHex) return false;

  try {
    const expected = Buffer.from(keyHex, "hex");
    const actual = scryptSync(String(plain), Buffer.from(saltHex, "hex"), expected.length, {
      N: COST,
    });
    // Length is checked first because timingSafeEqual throws on a mismatch
    // rather than returning false.
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}
