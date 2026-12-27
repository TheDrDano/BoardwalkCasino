/**
 * The rules for opening a poker table.
 *
 * Shared because the realtime service enforces them and the lobby form has to
 * show the same limits — two copies of "maximum big blind" is how a form starts
 * offering something the server then refuses.
 */

import { CREDITS_PER_CHIP } from "./chips.mjs";

const T = (tokens) => tokens * CREDITS_PER_CHIP;

/** One open table per player at a time. */
export const MAX_TABLES_PER_PLAYER = 1;

/** Reaped once empty for this long. House tables are exempt. */
export const IDLE_REAP_MS = 10 * 60 * 1000;

export const TABLE_LIMITS = {
  nameMax: 28,
  seats: [2, 3, 4, 5, 6, 8, 9],
  /**
   * BLINDS ARE CAPPED WELL BELOW WHAT THE HOUSE TABLES OFFER, ON PURPOSE.
   *
   * Poker is the one game here where tokens move between PLAYERS rather than
   * against the house, which makes a private table the obvious tool for chip
   * dumping: two accounts sit down, one folds every hand, and the balance
   * transfers. That is a real problem in every play-money poker room, and it
   * matters here because the leaderboards are public.
   *
   * A low ceiling does not prevent it — nothing short of collusion detection
   * does — but it bounds how fast it can happen, and the rake still applies to
   * every raked pot, so dumping is not free. The high-stakes games stay on
   * house tables, where the same limits apply to everyone.
   */
  // A big blind of 1 would leave a small blind of 1 as well.
  minBlind: T(2),
  maxBlind: T(500),
  /** Buy-in is expressed in big blinds, the way poker players actually think. */
  minBuyInBb: 20,
  maxBuyInBb: 200,
};

/**
 * Validates a create request. Returns an error string, or null when it is fine.
 *
 * Pure, so the form can call it on every keystroke and the server can call it
 * on the request without either trusting the other.
 */
export function validateTable({ name, bigBlind, maxSeats, buyInBb }) {
  const trimmed = String(name ?? "").trim();

  if (trimmed.length < 3) return "Give the table a name (3 characters or more).";
  if (trimmed.length > TABLE_LIMITS.nameMax) {
    return `Table names are at most ${TABLE_LIMITS.nameMax} characters.`;
  }

  // Names sit in a public lobby list, so the same impersonation rules that
  // apply to usernames apply here.
  if (/\b(admin|owner|staff|house|dealer|boardwalk|official)\b/i.test(trimmed)) {
    return "That name is reserved.";
  }

  if (!Number.isInteger(bigBlind) || bigBlind < TABLE_LIMITS.minBlind || bigBlind > TABLE_LIMITS.maxBlind) {
    return `Big blind must be between ${TABLE_LIMITS.minBlind} and ${TABLE_LIMITS.maxBlind} tokens.`;
  }

  if (!TABLE_LIMITS.seats.includes(maxSeats)) return "Pick a valid seat count.";

  if (
    !Number.isInteger(buyInBb) ||
    buyInBb < TABLE_LIMITS.minBuyInBb ||
    buyInBb > TABLE_LIMITS.maxBuyInBb
  ) {
    return `Buy-in must be between ${TABLE_LIMITS.minBuyInBb} and ${TABLE_LIMITS.maxBuyInBb} big blinds.`;
  }

  return null;
}
