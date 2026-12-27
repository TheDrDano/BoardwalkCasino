-- Idle detection.
--
-- The meter bills by the minute for as long as a session is open, and it cannot
-- tell "reading a long article" from "walked away with the tab open". This is
-- the column that lets it tell the difference: the player's own browser reports
-- real input -- a key, a click, a scroll -- and a session with none for long
-- enough is ended so the meter stops.

alter table browser_sessions
  add column if not exists last_active_at timestamptz;

-- Anything already open has never reported, and should not be closed for that.
update browser_sessions
   set last_active_at = now()
 where last_active_at is null
   and revoked_at is null;
