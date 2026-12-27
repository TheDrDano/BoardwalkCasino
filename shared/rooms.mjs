/**
 * Chat room rules, shared by the room form and the server that enforces them.
 *
 * The same reason as shared/poker.mjs: a name the form accepts and the server
 * rejects is a dead end the player cannot diagnose, and two copies of the rule
 * drift the first time one of them is edited.
 */

export const VISIBILITIES = ["open", "password", "closed"];

export const VISIBILITY_LABELS = {
  open: "Open — anyone can join",
  password: "Password — anyone with the password",
  closed: "Closed — invite only",
};

export const NAME_MIN = 3;
export const NAME_MAX = 32;

/**
 * Three rooms each.
 *
 * Not a resource limit — rooms are a row and a name. It is a moderation limit:
 * the cost of making a room is what stops one account from filling the room
 * list with a hundred of them, and the list is the only way anyone finds a
 * room at all.
 */
export const MAX_ROOMS_PER_USER = 3;

/** Rooms nobody may name, because they name something else. */
const RESERVED = new Set(["lobby", "crash", "roulette", "holdem", "blackjack", "system", "admin"]);

/**
 * A room's slug, and therefore its channel.
 *
 * ALWAYS PREFIXED WITH `room:`. Channels are a flat string namespace shared
 * with the games — "crash", "holdem:<id>", "lobby" — so an unprefixed slug is
 * one clever room name away from a player subscribing to a poker table's
 * channel and receiving its hole cards.
 */
export function slugify(name) {
  const base = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  return base ? `room:${base}` : "";
}

/** @returns {string|null} an error, or null if the room is valid. */
export function validateRoom({ name, visibility, password }) {
  const trimmed = String(name ?? "").trim();

  if (trimmed.length < NAME_MIN) return `Name must be at least ${NAME_MIN} characters.`;
  if (trimmed.length > NAME_MAX) return `Name must be ${NAME_MAX} characters or fewer.`;

  const slug = slugify(trimmed);
  if (!slug) return "That name has no letters or numbers in it.";
  if (RESERVED.has(slug.slice("room:".length))) return "That name is reserved.";

  if (!VISIBILITIES.includes(visibility)) return "Pick who can join.";

  if (visibility === "password" && String(password ?? "").length < 4) {
    return "A password room needs a password of at least 4 characters.";
  }

  return null;
}
