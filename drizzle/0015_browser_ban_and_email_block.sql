-- Two bans: from the browsers, and of an address.
--
-- ============================================================================
-- 1. BARRED FROM THE BROWSERS, BUT NOT FROM THE SITE.
-- ============================================================================
--
-- The same reasoning as table_banned. Somebody using the proxy browser for
-- something they should not is worth taking the browser away over, and it is
-- not worth taking away the twenty games they were playing fine. Folding the
-- two together would mean the only tool is the biggest one.
--
-- ============================================================================
-- 2. AN ADDRESS THAT CANNOT MAKE A NEW ACCOUNT.
-- ============================================================================
--
-- Banning an account stops that account. It does nothing about the same person
-- signing up again ten seconds later, which is the entire point of having
-- required an email in the first place.
--
-- `value` is either a normalised address or a whole domain written as
-- `@example.com`. Domains matter as much as addresses: a disposable-mail
-- provider is one row here and hundreds of accounts otherwise.

alter table users
  add column if not exists browser_banned boolean not null default false,
  add column if not exists browser_ban_reason text;

create table if not exists banned_emails (
  -- Normalised: lowercased, and any +tag removed. See normaliseEmail.
  value      text primary key,
  -- What was actually typed, so the list reads sensibly to a person.
  original   text,
  reason     text,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists banned_emails_created_idx on banned_emails (created_at desc);
