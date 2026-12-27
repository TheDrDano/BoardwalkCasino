import { createHash } from "node:crypto";

import { sql } from "./db.mjs";

/**
 * The connection hub: who is connected, what they are watching, and how a
 * message reaches them.
 *
 * Channels are flat strings — "lobby", "crash", "roulette", "holdem:<tableId>".
 * A client subscribes to what it is looking at, so a player on the Crash page
 * does not receive a tick for every poker table on the site.
 */

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME ?? "casino_session";

/** clientId -> { ws, user, channels:Set<string> } */
const clients = new Map();

/** How long someone can be disconnected before they lose their seats. */
const GONE_MS = 60_000;
/** userId -> timer, for players with no connection left. */
const goneTimers = new Map();
let onGone = () => {};

/** `callback(userId)` runs once a player has been gone for a minute. */
export function whenGone(callback) {
  onGone = callback;
}

const isConnected = (userId) => [...clients.values()].some((client) => client.user.id === userId);

/** channel -> Set<clientId> */
const channels = new Map();

let nextClientId = 1;

/* -------------------------------------------------------------------------- */
/* Authentication                                                              */
/* -------------------------------------------------------------------------- */

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

/**
 * Resolves the session cookie on the upgrade request to a user.
 *
 * ============================================================================
 * THE WEBSOCKET SHARES THE WEB APP'S SESSION TABLE. IT HAS NO AUTH OF ITS OWN.
 * ============================================================================
 *
 * A second credential — a token minted by the web app and passed in the URL,
 * say — would be a second thing that can be stolen, a second expiry to get
 * wrong, and a second place to revoke on ban. Reading the same `sessions` row
 * the HTTP side reads means signing out kills the socket, and a ban takes
 * effect on the next action rather than at the next reconnect.
 *
 * The digest, not the token, is what is stored — same as src/server/auth.ts —
 * so this query cannot be used to harvest working sessions.
 */
export async function authenticate(request) {
  const cookies = parseCookies(request.headers.cookie ?? "");
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;

  const id = createHash("sha256").update(token).digest("hex");

  const [row] = await sql`
    select u.id, u.username, u.display_name, u.role, u.balance,
           u.avatar_hue, u.avatar_key, u.banned, u.muted_until, u.total_wagered,
           u.level_override, u.table_banned, u.table_ban_reason
      from sessions s
      join users u on u.id = s.user_id
     where s.id = ${id}
       and s.expires_at > now()
     limit 1
  `;

  if (!row || row.banned) return null;

  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    balance: Number(row.balance),
    avatarHue: row.avatar_hue,
    avatarKey: row.avatar_key,
    // Level is DERIVED from this, never stored — see shared/levels.mjs.
    totalWagered: Number(row.total_wagered),
    /** Operator-set level, or null for the earned one. */
    levelOverride: row.level_override,
    /** Barred from the live tables only; the rest of the site still works. */
    tableBanned: row.table_banned,
    tableBanReason: row.table_ban_reason,
    mutedUntil: row.muted_until,
  };
}

/**
 * Re-reads what decides what a connected player may do.
 *
 * `authenticate` runs once per connection and a tab can stay open for hours. Someone who
 * reached level 5 on the solo games was still told that the tables unlock at level 5, until
 * they reloaded the page.
 */
export async function refreshUser(user) {
  const [row] = await sql`
    select display_name, banned, muted_until, total_wagered, level_override, table_banned,
           table_ban_reason
      from users where id = ${user.id}
  `;
  if (!row || row.banned) return false;

  user.displayName = row.display_name;
  user.mutedUntil = row.muted_until;
  user.totalWagered = Number(row.total_wagered);
  user.levelOverride = row.level_override;
  user.tableBanned = row.table_banned;
  user.tableBanReason = row.table_ban_reason;
  return true;
}

/* -------------------------------------------------------------------------- */
/* Registry                                                                    */
/* -------------------------------------------------------------------------- */

export function addClient(ws, user) {
  const id = nextClientId++;
  clients.set(id, { ws, user, channels: new Set() });
  clearTimeout(goneTimers.get(user.id));
  goneTimers.delete(user.id);
  return id;
}

export function removeClient(id) {
  const client = clients.get(id);
  if (!client) return;
  for (const channel of client.channels) {
    channels.get(channel)?.delete(id);
    if (channels.get(channel)?.size === 0) channels.delete(channel);
  }
  clients.delete(id);

  const userId = client.user.id;
  if (isConnected(userId)) return;
  clearTimeout(goneTimers.get(userId));
  goneTimers.set(
    userId,
    setTimeout(() => {
      goneTimers.delete(userId);
      if (!isConnected(userId)) onGone(userId);
    }, GONE_MS),
  );
}

export function getClient(id) {
  return clients.get(id);
}

export function subscribe(id, channel) {
  const client = clients.get(id);
  if (!client) return;
  client.channels.add(channel);
  if (!channels.has(channel)) channels.set(channel, new Set());
  channels.get(channel).add(id);
}

export function unsubscribe(id, channel) {
  const client = clients.get(id);
  if (!client) return;
  client.channels.delete(channel);
  channels.get(channel)?.delete(id);
  if (channels.get(channel)?.size === 0) channels.delete(channel);
}

/* -------------------------------------------------------------------------- */
/* Sending                                                                     */
/* -------------------------------------------------------------------------- */

const OPEN = 1; // ws.OPEN, without importing ws here

export function send(id, message) {
  const client = clients.get(id);
  if (!client || client.ws.readyState !== OPEN) return;
  client.ws.send(JSON.stringify(message));
}

/**
 * Sends to everyone on a channel.
 *
 * The payload is serialised ONCE rather than per recipient. Crash ticks at 20Hz
 * to every watcher, and JSON.stringify per client per tick is the difference
 * between a flat CPU line and a sawtooth that gets worse with every player.
 */
export function broadcast(channel, message) {
  const subscribers = channels.get(channel);
  if (!subscribers || subscribers.size === 0) return;

  const payload = JSON.stringify(message);
  for (const id of subscribers) {
    const client = clients.get(id);
    if (client && client.ws.readyState === OPEN) client.ws.send(payload);
  }
}

/**
 * The client ids watching a channel.
 *
 * Exists for Hold'em, which cannot use `broadcast` at all: every recipient gets
 * a different payload because hole cards belong to exactly one of them. See the
 * header of realtime/holdem.mjs.
 */
export function subscribersOf(channel) {
  return [...(channels.get(channel) ?? [])];
}

/** Sends to every connection belonging to one user — they may have several tabs. */
export function sendToUser(userId, message) {
  const payload = JSON.stringify(message);
  for (const client of clients.values()) {
    if (client.user.id === userId && client.ws.readyState === OPEN) client.ws.send(payload);
  }
}

/**
 * Pushes a fresh balance to every tab a player has open.
 *
 * Reads BOTH numbers itself rather than taking the balance the caller already
 * has in hand. Turnover has to ride along — the header's level bar is derived
 * from it, and a balance that moves while the level bar sits still is the sort
 * of thing people notice and assume is broken — and threading a second value
 * out through every settlement path in four games is how one of them ends up
 * pushing a stale number. One primary-key lookup after the transaction has
 * already committed is not the expensive part of settling a round.
 */
export async function pushWallet(userId) {
  const [row] = await sql`
    select balance, total_wagered from users where id = ${userId}
  `;
  if (!row) return;

  sendToUser(userId, {
    t: "balance",
    balance: Number(row.balance),
    totalWagered: Number(row.total_wagered),
  });
}

export function onlineCount() {
  // Distinct PEOPLE, not sockets. Someone with three tabs open is one player,
  // and a counter that says otherwise makes the site look busier than it is.
  return new Set([...clients.values()].map((client) => client.user.id)).size;
}

export function stats() {
  return {
    connections: clients.size,
    players: onlineCount(),
    channels: channels.size,
  };
}

/* -------------------------------------------------------------------------- */
/* Live bet feed                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The scrolling ticker of everyone's bets.
 *
 * Held in memory as a ring buffer rather than queried per subscriber: this
 * updates several times a second and every connected client wants the same
 * list, so a database round trip per viewer per bet is the easiest way to
 * turn a busy lobby into a slow one.
 */
const FEED_SIZE = 40;
const feed = [];

export function pushFeed(entry) {
  feed.unshift(entry);
  if (feed.length > FEED_SIZE) feed.pop();
  broadcast("lobby", { t: "feed:add", entry });
}

export function recentFeed() {
  return feed;
}

/** Seeds the ticker from the database on boot, so a restart is not an empty page. */
export async function primeFeed() {
  const rows = await sql`
    select b.id, b.game, b.stake, b.multiplier, b.payout, b.profit, b.created_at,
           u.display_name, u.avatar_hue, u.avatar_key
      from bets b
      join users u on u.id = b.user_id
     order by b.created_at desc
     limit ${FEED_SIZE}
  `;

  feed.length = 0;
  for (const row of rows) {
    feed.push({
      id: row.id,
      game: row.game,
      username: row.display_name,
      avatarHue: row.avatar_hue,
      avatarKey: row.avatar_key,
      stake: Number(row.stake),
      multiplier: Number(row.multiplier),
      payout: Number(row.payout),
      profit: Number(row.profit),
      at: row.created_at,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* Revocation                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Drops sockets belonging to accounts that have been deleted or banned.
 *
 * ============================================================================
 * AUTHORISATION IS CHECKED AT THE HANDSHAKE, AND A SOCKET LIVES FOR HOURS.
 * ============================================================================
 *
 * `authenticate()` runs once, on the upgrade request, and the user object it
 * returns is then held in memory for as long as the tab stays open. Nothing in
 * that path ever looks at the database again, so an account banned or deleted
 * from the panel keeps its live connection: it can still chat, still sit down,
 * still bet. For a ban that is a moderation tool that visibly does not work.
 * For a deletion it is worse — every insert the socket makes now points at a
 * user row that is gone, so the round fails on a foreign key somewhere deep
 * inside a settlement instead of at the door.
 *
 * A sweep is the right shape for this rather than a push from the web app: the
 * two run in separate containers with no channel between them, and adding one
 * means an internal HTTP endpoint that has to be authenticated and firewalled.
 * One indexed query a minute over the connected user ids costs nothing and
 * cannot be missed if the web app is mid-restart when the ban lands.
 */
export function startRevocationSweeper(intervalMs = 60_000) {
  const timer = setInterval(async () => {
    const userIds = [...new Set([...clients.values()].map((client) => client.user?.id))].filter(
      Boolean,
    );
    if (userIds.length === 0) return;

    try {
      const rows = await sql`
        select id, banned from users where id = any(${userIds}::uuid[])
      `;

      const alive = new Map(rows.map((row) => [row.id, row.banned]));

      for (const [clientId, client] of clients) {
        const id = client.user?.id;
        if (!id) continue;

        const banned = alive.get(id);
        // `undefined` means the row is gone entirely — a deleted account.
        if (banned === undefined || banned === true) {
          send(clientId, {
            t: "revoked",
            reason: banned === true ? "banned" : "deleted",
          });
          // Closed rather than merely unsubscribed, so the client's own
          // reconnect logic runs and lands on the signed-out path.
          try {
            client.ws.close(4001, "revoked");
          } catch {
            /* already gone */
          }
          removeClient(clientId);
        }
      }
    } catch (error) {
      console.error("[hub] revocation sweep failed", error);
    }
  }, intervalMs);

  timer.unref?.();
  return timer;
}
