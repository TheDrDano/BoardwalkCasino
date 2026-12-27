-- Chat rooms.
--
-- `chat_messages.room` stays a plain text slug rather than becoming a foreign
-- key into this table. The rooms that matter most are the ones attached to a
-- live game -- "holdem:<tableId>", "crash", "lobby" -- and those have no row
-- here and never will: the right to talk in them is the right to be subscribed
-- to that channel, which the game already decides. Only USER-MADE rooms need a
-- row, because only they have an owner, a password and a membership list.
--
-- A foreign key would mean inventing a row for every poker table at creation
-- time and cleaning it up at reaping time, to describe a permission that is
-- already enforced somewhere else.

create table if not exists chat_rooms (
  id              uuid primary key default gen_random_uuid(),

  -- The slug IS the channel name and the message key: "room:card-room".
  -- Prefixed so a user-made room can never collide with "lobby" or with a
  -- game channel.
  slug            text not null unique,
  name            text not null,

  -- open     - anyone can join
  -- password - anyone with the password can join
  -- closed   - invite only
  visibility      text not null default 'open',

  -- Null unless visibility = 'password'. Scrypt, salted per room; see
  -- shared/room-secret.mjs for why this is not bcrypt.
  password_hash   text,

  created_by      uuid references users(id) on delete set null,
  archived        boolean not null default false,
  created_at      timestamptz not null default now(),
  last_message_at timestamptz
);

create index if not exists chat_rooms_active_idx
  on chat_rooms (last_message_at desc nulls last)
  where not archived;

create table if not exists chat_room_members (
  room_id   uuid not null references chat_rooms(id) on delete cascade,
  user_id   uuid not null references users(id) on delete cascade,

  -- 'owner' can invite, rename and archive. The creator is the first one.
  role      text not null default 'member',
  joined_at timestamptz not null default now(),

  primary key (room_id, user_id)
);

create index if not exists chat_room_members_user_idx
  on chat_room_members (user_id);
