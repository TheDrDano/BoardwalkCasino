-- Accounts are not created until the code is entered.
--
-- ============================================================================
-- THE GATE USED TO BE A REDIRECT, AND A REDIRECT IS NOT A GATE.
-- ============================================================================
--
-- The first version created the account immediately and then bounced
-- unverified players to /verify from the layout. That stops a person browsing
-- the site; it does not stop anything else. Server actions and API routes do
-- not render the layout, so an unverified account could still place bets, open
-- a browser and claim the daily cache -- everything that actually matters --
-- simply by not following the redirect.
--
-- So there is nothing to bypass any more: until the code is entered there is no
-- user row, no session, no balance and no ledger. A pending signup is a
-- password hash and an address waiting to become an account.
--
-- The password is stored HASHED here, exactly as it would be in `users`. A
-- holding table is still a table, and it must never be the one place a plaintext
-- password exists.

create table if not exists pending_signups (
  id            uuid primary key default gen_random_uuid(),

  username      text not null,
  email         text not null,
  password_hash text not null,

  code          text not null,
  tries         smallint not null default 0,
  sent_at       timestamptz not null default now(),

  -- Unclaimed signups are rubbish after an hour, and the cleanup below is what
  -- stops this table growing forever on abandoned attempts.
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);

-- One live attempt per address, so asking again replaces rather than stacks.
create unique index if not exists pending_signups_email_key on pending_signups (email);
-- And one per username, so two people cannot both be mid-signup for the same
-- name and only discover it at the very end.
create unique index if not exists pending_signups_username_key on pending_signups (username);

create index if not exists pending_signups_expires_idx on pending_signups (expires_at);
