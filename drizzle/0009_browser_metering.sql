-- The browser is rented by the minute.
--
-- `billed_through` is the instant the session is paid up to. The meter charges
-- forward from it in whole minutes, so a tick that arrives late bills for the
-- time that actually elapsed rather than a fixed amount -- and a session that
-- nobody is looking at stops costing anything the moment the router stops
-- asking about it.
--
-- Set to `now() + one minute` at creation, because the first minute is paid
-- before the row exists. See shared/browser-policy.mjs.

alter table browser_sessions
  add column if not exists billed_through timestamptz;

-- Anything already open was created before metering existed. Give it a minute
-- of grace rather than billing retroactively for time nobody was charged for.
update browser_sessions
   set billed_through = now() + interval '1 minute'
 where billed_through is null
   and revoked_at is null;

alter table browser_sessions
  add column if not exists tokens_spent bigint not null default 0;
