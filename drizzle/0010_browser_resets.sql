-- Fresh-browser-per-session, without the Docker socket.
--
-- The ask was "a new container each time, deleted when I stop". Creating and
-- destroying containers needs the Docker API, and nothing in this stack is
-- allowed to hold that socket -- whatever holds it can start a privileged
-- container with the host filesystem mounted, which is root on the machine.
--
-- What a player actually wants from a new container is a browser with nothing
-- of theirs left in it: no history, no cookies, no logins. That is the profile,
-- not the container. So the container stays and the PROFILE is destroyed --
-- wiped when a session starts and again when it ends -- which gives the same
-- visible result from the same starting state.
--
-- One row per pending wipe. The agent inside the container polls, takes the
-- row, and deletes it; a row that is present means "this browser still has
-- somebody's data in it".

create table if not exists browser_resets (
  member       text primary key,
  requested_at timestamptz not null default now(),
  reason       text
);
