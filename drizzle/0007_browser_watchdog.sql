-- The proxy browser's watchdog, replacing the kiosk's.
--
-- The kiosk is gone (a curated reader, not what was asked for); the proxy
-- browser replaces it. What carries over is the requirement it was built
-- around: somebody has to be able to see what was looked at.
--
-- One row per request the browser made, written by casino-browser-proxy through
-- casino-www. `host` is the destination; for CONNECT that is all there is,
-- because the tunnel is not decrypted -- the proxy sees the hostname and
-- nothing inside it. That is deliberate: reading the contents would mean
-- installing a root CA in the browser and being able to see everything typed
-- into it, which is a much larger thing to own than a list of visited hosts.

drop table if exists kiosk_visits;

create table if not exists browser_requests (
  id         uuid primary key default gen_random_uuid(),

  -- 'connect' (https, tunnelled) or 'http'.
  kind       text not null,
  host       text not null,
  port       integer not null default 0,

  -- Only ever populated for plain http. An https path is inside the tunnel and
  -- this service cannot see it.
  path       text,

  -- Set when the proxy refused, with why. The interesting column.
  refused    text,

  created_at timestamptz not null default now()
);

create index if not exists browser_requests_created_idx on browser_requests (created_at desc);
create index if not exists browser_requests_host_idx    on browser_requests (host, created_at desc);

create index if not exists browser_requests_refused_idx
  on browser_requests (created_at desc)
  where refused is not null;
