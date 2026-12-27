-- The Pier Kiosk watchdog.
--
-- Every search and every article opened, with who did it and whether it was
-- allowed. This table IS the watchdog: the kiosk was asked for with one so the
-- operator can see what is being looked up, and players are told plainly on the
-- page that it exists. A log nobody is told about is surveillance; a log people
-- are told about is a house rule.
--
-- `term` is stored raw, exactly as typed. Normalising it would make the log
-- less useful for the one job it has.

create table if not exists kiosk_visits (
  id         uuid primary key default gen_random_uuid(),

  user_id    uuid not null references users(id) on delete cascade,

  -- 'search' or 'read'.
  action     text not null,
  -- The source key from shared/kiosk.mjs -- 'wikipedia', 'dictionary'.
  source     text not null,
  term       text not null,

  -- Null when the request was refused before it reached the fetcher.
  results    integer,

  -- Set when the request was NOT carried out, with the reason. A refusal is
  -- more interesting to an operator than a success, so it is a column rather
  -- than an absence.
  refused    text,

  -- What it cost. Kept here as well as in the ledger so the kiosk page can show
  -- a player their own spend without a join across every transaction.
  cost       bigint not null default 0,

  created_at timestamptz not null default now()
);

create index if not exists kiosk_visits_created_idx on kiosk_visits (created_at desc);
create index if not exists kiosk_visits_user_idx    on kiosk_visits (user_id, created_at desc);

-- Partial, because the operator view that matters most is "what got refused",
-- and that is a small slice of a table that will otherwise grow steadily.
create index if not exists kiosk_visits_refused_idx
  on kiosk_visits (created_at desc)
  where refused is not null;
