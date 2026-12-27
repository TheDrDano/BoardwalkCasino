import { sql } from "./db.mjs";
import { broadcast, getClient, send, subscribe, unsubscribe } from "./hub.mjs";
import { hashRoomPassword, verifyRoomPassword } from "../shared/room-secret.mjs";
import { MAX_ROOMS_PER_USER, slugify, validateRoom } from "../shared/rooms.mjs";

/**
 * Chat rooms.
 *
 * ============================================================================
 * A ROOM IS A CHANNEL, AND THE RIGHT TO TALK IN ONE IS THE RIGHT TO BE IN IT.
 * ============================================================================
 *
 * There are three kinds of room and they are authorised in three different
 * ways, which is why `denyReason` below is the only place that decides:
 *
 *  - "lobby" is the global room. Everyone signed in, always.
 *  - GAME rooms — "crash", "roulette", "holdem:<id>", "bj:<id>" — have no row
 *    in `chat_rooms` and no membership list. The permission is already decided
 *    by the game: you may talk at a poker table if you are subscribed to that
 *    table's channel, because that is exactly the set of people looking at it.
 *  - USER rooms — "room:<slug>" — have a row, an owner and a membership list,
 *    because those are the only rooms where "who is allowed in" is a question
 *    with an answer that has to be stored.
 *
 * The one rule that must never be relaxed: a client asks to post to a room BY
 * NAME, and the name is not evidence of anything. Every path below re-derives
 * whether that client may be there rather than trusting that it subscribed.
 */

const CHAT_LIMIT = 240;
const HISTORY_LIMIT = 60;

/** Channels a client may talk in purely by being subscribed to the game. */
function isGameRoom(room) {
  return (
    room === "crash" || room === "roulette" || room.startsWith("holdem:") || room.startsWith("bj:")
  );
}

/**
 * May this client post to this room?
 *
 * @returns {Promise<string|null>} an error to show the player, or null if they may.
 */
async function denyReason(clientId, user, room) {
  if (room === "lobby") return null;

  if (isGameRoom(room)) {
    // SUBSCRIPTION IS THE PERMISSION, and the client cannot fake it: the
    // subscription set is our own record of what we send it, not something it
    // told us about itself.
    const client = getClient(clientId);
    if (!client?.channels.has(room)) return "You are not at that table.";
    return null;
  }

  if (!room.startsWith("room:")) return "No such room.";

  const [entry] = await sql`
    select r.id, r.visibility, r.archived, m.user_id as member
      from chat_rooms r
      left join chat_room_members m on m.room_id = r.id and m.user_id = ${user.id}
     where r.slug = ${room}
     limit 1
  `;

  if (!entry) return "No such room.";
  if (entry.archived) return "That room is closed.";

  // Open rooms still require having joined — otherwise leaving would not mean
  // anything, and a player could talk into a room that does not list them.
  if (!entry.member) return "Join the room first.";

  return null;
}

/* -------------------------------------------------------------------------- */
/* Posting                                                                     */
/* -------------------------------------------------------------------------- */

/** userId -> timestamps, for the rate limit. Shared across every room. */
const history = new Map();
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 5;

export async function post(clientId, user, room, body) {
  const target = String(room ?? "lobby");

  if (user.mutedUntil && new Date(user.mutedUntil) > new Date()) {
    send(clientId, { t: "error", message: "You are muted." });
    return;
  }

  const text = String(body ?? "").trim().slice(0, CHAT_LIMIT);
  if (!text) return;

  const deny = await denyReason(clientId, user, target);
  if (deny) {
    send(clientId, { t: "error", message: deny });
    return;
  }

  // Five messages per ten seconds ACROSS ALL ROOMS. Per-room would let one
  // account spam five rooms at five times the rate, which is the shape spam
  // actually takes.
  const now = Date.now();
  const recent = (history.get(user.id) ?? []).filter((at) => now - at < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    send(clientId, { t: "error", message: "Slow down." });
    return;
  }
  recent.push(now);
  history.set(user.id, recent);

  const [row] = await sql`
    insert into chat_messages (room, user_id, body)
    values (${target}, ${user.id}, ${text})
    returning id, created_at
  `;

  if (target.startsWith("room:")) {
    await sql`update chat_rooms set last_message_at = now() where slug = ${target}`;
  }

  broadcast(target, {
    t: "chat",
    room: target,
    message: {
      id: row.id,
      userId: user.id,
      username: user.displayName,
      role: user.role,
      avatarHue: user.avatarHue,
      avatarKey: user.avatarKey,
      body: text,
      at: row.created_at,
    },
  });
}

/** The last N messages in a room, for a client that has just opened it. */
export async function sendHistory(clientId, user, room) {
  const target = String(room ?? "lobby");

  const deny = await denyReason(clientId, user, target);
  if (deny) {
    // Not an error toast: opening a room you are not in is a normal thing to do
    // from a stale room list, and the list corrects itself a moment later.
    send(clientId, { t: "chat:history", room: target, messages: [] });
    return;
  }

  const rows = await sql`
    select c.id, c.user_id, c.body, c.created_at,
           u.display_name, u.role, u.avatar_hue, u.avatar_key
      from chat_messages c
      join users u on u.id = c.user_id
     where c.room = ${target} and not c.deleted
     order by c.created_at desc
     limit ${HISTORY_LIMIT}
  `;

  send(clientId, {
    t: "chat:history",
    room: target,
    messages: rows.reverse().map((row) => ({
      id: row.id,
      userId: row.user_id,
      username: row.display_name,
      role: row.role,
      avatarHue: row.avatar_hue,
      avatarKey: row.avatar_key,
      body: row.body,
      at: row.created_at,
    })),
  });
}

/* -------------------------------------------------------------------------- */
/* The room list                                                               */
/* -------------------------------------------------------------------------- */

/**
 * The rooms this player can see.
 *
 * CLOSED ROOMS THEY ARE NOT IN DO NOT APPEAR. A closed room that shows up in
 * the list with a padlock on it has already leaked the two things worth
 * hiding — that it exists and what it is called.
 */
export async function sendRooms(clientId, user) {
  const rows = await sql`
    select r.slug, r.name, r.visibility, r.last_message_at,
           m.user_id is not null as joined,
           m.role as my_role,
           (select count(*) from chat_room_members where room_id = r.id)::int as members
      from chat_rooms r
      left join chat_room_members m on m.room_id = r.id and m.user_id = ${user.id}
     where not r.archived
       and (r.visibility <> 'closed' or m.user_id is not null)
     order by r.last_message_at desc nulls last, r.created_at desc
     limit 60
  `;

  send(clientId, {
    t: "chat:rooms",
    rooms: rows.map((row) => ({
      slug: row.slug,
      name: row.name,
      visibility: row.visibility,
      joined: row.joined,
      owner: row.my_role === "owner",
      members: row.members,
      lastMessageAt: row.last_message_at,
    })),
  });
}

/* -------------------------------------------------------------------------- */
/* Making and joining                                                          */
/* -------------------------------------------------------------------------- */

export async function create(clientId, user, { name, visibility, password }) {
  const problem = validateRoom({ name, visibility, password });
  if (problem) {
    send(clientId, { t: "error", message: problem });
    return;
  }

  const [{ mine }] = await sql`
    select count(*)::int as mine
      from chat_rooms
     where created_by = ${user.id} and not archived
  `;

  if (mine >= MAX_ROOMS_PER_USER) {
    send(clientId, {
      t: "error",
      message: `You already have ${MAX_ROOMS_PER_USER} rooms. Leave one first.`,
    });
    return;
  }

  const slug = slugify(name);
  const trimmed = String(name).trim();
  const hash = visibility === "password" ? hashRoomPassword(password) : null;

  let room;
  try {
    [room] = await sql`
      insert into chat_rooms (slug, name, visibility, password_hash, created_by, last_message_at)
      values (${slug}, ${trimmed}, ${visibility}, ${hash}, ${user.id}, now())
      returning id, slug
    `;
  } catch {
    // The unique index on `slug` is the only thing that realistically fails
    // here, and it means somebody already has that name.
    send(clientId, { t: "error", message: "A room with that name already exists." });
    return;
  }

  await sql`
    insert into chat_room_members (room_id, user_id, role)
    values (${room.id}, ${user.id}, 'owner')
  `;

  subscribe(clientId, room.slug);
  send(clientId, { t: "chat:joined", room: room.slug });
  await sendRooms(clientId, user);
  await sendHistory(clientId, user, room.slug);
}

export async function join(clientId, user, { slug, password }) {
  const target = String(slug ?? "");
  if (!target.startsWith("room:")) return;

  const [room] = await sql`
    select id, slug, visibility, password_hash, archived
      from chat_rooms where slug = ${target} limit 1
  `;

  if (!room || room.archived) {
    send(clientId, { t: "error", message: "No such room." });
    return;
  }

  const [existing] = await sql`
    select 1 from chat_room_members where room_id = ${room.id} and user_id = ${user.id}
  `;

  if (!existing) {
    if (room.visibility === "closed") {
      send(clientId, { t: "error", message: "That room is invite only." });
      return;
    }

    if (room.visibility === "password" && !verifyRoomPassword(password, room.password_hash)) {
      send(clientId, { t: "error", message: "That password is not right." });
      return;
    }

    await sql`
      insert into chat_room_members (room_id, user_id) values (${room.id}, ${user.id})
      on conflict do nothing
    `;
  }

  subscribe(clientId, room.slug);
  send(clientId, { t: "chat:joined", room: room.slug });
  await sendRooms(clientId, user);
  await sendHistory(clientId, user, room.slug);
}

export async function leave(clientId, user, slug) {
  const target = String(slug ?? "");
  if (!target.startsWith("room:")) return;

  const [room] = await sql`select id from chat_rooms where slug = ${target} limit 1`;
  if (!room) return;

  await sql`delete from chat_room_members where room_id = ${room.id} and user_id = ${user.id}`;

  // A room whose last member leaves is ARCHIVED, NOT DELETED. Its messages are
  // still part of their authors' history, and a slug coming back to life under
  // a new owner with the old conversation still sitting in it would be a
  // genuinely strange thing to walk into.
  const [{ remaining }] = await sql`
    select count(*)::int as remaining from chat_room_members where room_id = ${room.id}
  `;
  if (remaining === 0) {
    await sql`update chat_rooms set archived = true where id = ${room.id}`;
  }

  unsubscribe(clientId, target);
  send(clientId, { t: "chat:left", room: target });
  await sendRooms(clientId, user);
}

/** The owner of a room adds someone by name — the only way into a closed one. */
export async function invite(clientId, user, { slug, username }) {
  const target = String(slug ?? "");
  const name = String(username ?? "").trim().toLowerCase();
  if (!target.startsWith("room:") || !name) return;

  const [room] = await sql`
    select r.id, m.role
      from chat_rooms r
      join chat_room_members m on m.room_id = r.id and m.user_id = ${user.id}
     where r.slug = ${target} and not r.archived
     limit 1
  `;

  if (!room || room.role !== "owner") {
    send(clientId, { t: "error", message: "Only the room owner can invite." });
    return;
  }

  const [invitee] = await sql`select id, display_name from users where username = ${name} limit 1`;
  if (!invitee) {
    send(clientId, { t: "error", message: "No player by that name." });
    return;
  }

  await sql`
    insert into chat_room_members (room_id, user_id) values (${room.id}, ${invitee.id})
    on conflict do nothing
  `;

  send(clientId, { t: "chat:invited", username: invitee.display_name });
}

/**
 * Re-subscribes a reconnecting client to the user rooms it belongs to.
 *
 * Subscriptions live in memory on this process, so a redeploy or a dropped
 * socket loses every one of them. Without this a player who was mid-conversation
 * comes back to a room that has gone silent, with nothing to indicate why.
 */
export async function restoreSubscriptions(clientId, user) {
  const rows = await sql`
    select r.slug
      from chat_room_members m
      join chat_rooms r on r.id = m.room_id
     where m.user_id = ${user.id} and not r.archived
  `;

  for (const row of rows) subscribe(clientId, row.slug);
}
