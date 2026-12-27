-- Two things: browsers that actually shut down, and an off switch.
--
-- ============================================================================
-- 1. AN IDLE SESSION ENDED, BUT THE BROWSER KEPT RUNNING.
-- ============================================================================
--
-- Idle detection already revoked the session and queued a profile wipe, and the
-- agent then brought the desktop straight back up -- so an abandoned browser
-- stopped billing and carried on holding about a gigabyte of memory for nobody.
-- With six of them that is most of the host.
--
-- `action` tells the agent which of the two things to do:
--
--   'wipe'  destroy the profile and bring the desktop UP   (a session starting)
--   'close' destroy the profile and leave it DOWN          (a session ending)
--
-- ============================================================================
-- 2. AN OFF SWITCH FOR THE WHOLE FEATURE.
-- ============================================================================
--
-- The browsers are the one part of this product that reaches the public
-- internet from this machine. When something is wrong -- an abuse report, a
-- suspicious pattern in the watchdog, a host under load -- the useful control
-- is one that stops it NOW, without a deploy and without picking through
-- sessions one at a time.

alter table browser_resets
  add column if not exists action text not null default 'wipe';

create table if not exists settings (
  key        text primary key,
  value      text not null,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);
