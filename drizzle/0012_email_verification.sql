-- Email is now required, and verified with a code.
--
-- It used to be optional -- there is no real money here, so there was nothing
-- to recover and no reason to demand an address. Requiring it changes what an
-- account is: one person can no longer make twenty of them for the daily cache
-- and the sweepstakes without twenty working inboxes.
--
-- EXISTING ACCOUNTS ARE GRANDFATHERED. Anyone who signed up under the old rule
-- keeps their account and their email stays optional -- rewriting the rule
-- underneath people who already followed it would lock them out of a site they
-- were using correctly.

alter table users
  add column if not exists email_verified_at timestamptz,
  add column if not exists email_code text,
  add column if not exists email_code_sent_at timestamptz,
  add column if not exists email_code_tries smallint not null default 0;

-- Every account that exists today predates the requirement, so it is treated as
-- settled. New accounts start with a null and have to verify.
update users
   set email_verified_at = now()
 where email_verified_at is null;

create index if not exists users_email_code_idx on users (email) where email_code is not null;
