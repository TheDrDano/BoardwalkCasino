-- Signing in with Google.
--
-- `google_sub` is Google's own id for the person. It never changes, while an email address can,
-- so it is the only thing a Google sign-in is matched on.
alter table users add column if not exists google_sub text;
create unique index if not exists users_google_sub_key on users (google_sub) where google_sub is not null;

-- An account made with Google has no password.
alter table users alter column password_hash drop not null;

-- Live blackjack bets, written when the chips leave the balance.
--
-- A hand lives in the realtime process's memory. Without a row here, a restart in the middle of
-- a hand kept the bets: there was nothing on disk to refund them from. Crash and live roulette
-- already work this way.
create table if not exists blackjack_bets (
  id          uuid primary key default gen_random_uuid(),
  table_id    uuid not null references blackjack_tables(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  stake       bigint not null,
  settled     boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists blackjack_bets_open_idx on blackjack_bets (user_id) where not settled;
