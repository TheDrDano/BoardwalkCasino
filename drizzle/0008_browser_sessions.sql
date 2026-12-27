-- Multi-tenant browsers: who has one, and what they looked for.
--
-- A session is addressed as /u/<slot>/<key>/ where `slot` is a six-digit public
-- label and `key` is the bearer secret. Only a HASH of the key is stored: the
-- router sends the digest, never the key, so a dump of this table does not hand
-- anyone a working session.

create table if not exists browser_sessions (
  id          uuid primary key default gen_random_uuid(),

  user_id     uuid not null references users(id) on delete cascade,

  -- The six digits in the URL. Unique among LIVE sessions only, which is why
  -- the index below is partial -- an expired slot can be handed out again.
  slot        text not null,

  -- sha256 of the key. Never the key itself.
  key_hash    text not null,

  -- Which browser container in the pool this session drives.
  pool_member text not null,

  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  last_seen_at timestamptz,

  created_at  timestamptz not null default now()
);

create unique index if not exists browser_sessions_live_slot
  on browser_sessions (slot)
  where revoked_at is null;

-- A pool member drives one session at a time. Same partial-index reasoning:
-- once a session ends the container is free for the next person.
create unique index if not exists browser_sessions_live_member
  on browser_sessions (pool_member)
  where revoked_at is null;

create index if not exists browser_sessions_user_idx on browser_sessions (user_id, created_at desc);
create index if not exists browser_sessions_hash_idx on browser_sessions (key_hash);

-- ---------------------------------------------------------------------------
-- Searches
-- ---------------------------------------------------------------------------
-- Every search typed into any of the browsers, and whether it was refused.
--
-- This is populated because the browsers' default search provider points AT the
-- router, not because anything is decrypted. An https search made on a search
-- engine's own page is inside a tunnel this system does not open.

create table if not exists browser_searches (
  id         uuid primary key default gen_random_uuid(),

  session_id uuid references browser_sessions(id) on delete set null,
  user_id    uuid references users(id) on delete cascade,
  slot       text,

  term       text not null,
  refused    text,

  created_at timestamptz not null default now()
);

create index if not exists browser_searches_created_idx on browser_searches (created_at desc);
create index if not exists browser_searches_user_idx    on browser_searches (user_id, created_at desc);

create index if not exists browser_searches_refused_idx
  on browser_searches (created_at desc)
  where refused is not null;

-- ---------------------------------------------------------------------------
-- Operator blocklist
-- ---------------------------------------------------------------------------
-- Patterns the operator adds on top of the fixed ones in
-- shared/browser-policy.mjs. Kept in the database so a block does not need a
-- redeploy -- the person who needs to add one is usually watching it happen.

create table if not exists browser_blocklist (
  id         uuid primary key default gen_random_uuid(),

  -- 'search' or 'host'.
  kind       text not null,
  -- A regular expression, matched case-insensitively. An invalid one is
  -- skipped at match time rather than breaking the watchdog.
  pattern    text not null,
  reason     text,

  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists browser_blocklist_kind_idx on browser_blocklist (kind);

-- The per-request log gains a session, so an operator can tell whose browser
-- made a request rather than only that one did.
alter table browser_requests add column if not exists slot text;
create index if not exists browser_requests_slot_idx on browser_requests (slot, created_at desc);
