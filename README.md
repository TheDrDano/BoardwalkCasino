# Boardwalk

A play-money casino. Twenty games, four of them live multiplayer, all provably
fair. Chips are free, cannot be bought, and cannot be cashed out — there is no
payment processing anywhere in this product, and none was ever built.

Runs at `casino.otmstudio.xyz`, with the operator panel at
`m-casino.otmstudio.xyz`.

---

## Why it exists

The interesting parts of a casino are the parts you normally cannot see: the
drawing rules that make baccarat a coin flip with a 1.06% tax, why blackjack
pays 3:2 and what changes at 6:5, how a side pot is actually computed, why a
slot machine uses reel strips instead of picking symbols at random.

Implementing those honestly — with the edge stated on every tile and the
randomness checkable by the player — is a better explanation than an article.
That is the whole brief.

---

## Shape

Three containers, one database.

```
                        Caddy  (Sites/www/Caddyfile)
                          │
          ┌───────────────┴────────────────┐
          │ everything                     │ /ws
          ▼                                ▼
    casino-www :3030                casino-realtime :3031
    Next.js                         plain Node + ws
    lobby, 13 solo games,           crash, live roulette,
    operator panel, health          hold'em, live blackjack,
          │      │                  chat, presence, bet feed
          │      └──────┬───────────────────┘
          │             ▼
          │        casino-db :5432
          │        (casino-internal, no route off the host)
          │
          │ casino-kiosk-link (internal)
          ▼
    casino-kiosk :3032
    the Pier Kiosk fetcher — no database, no secrets,
    unreachable from Caddy or the internet
```

**Why two processes.** Next's `output: "standalone"` traces only what Next
imports, so a WebSocket server bolted onto a custom server quietly loses its
dependencies at build time. Running the game loops separately also means a
crash in the poker engine cannot take the website down, and a rules change is a
restart rather than a rebuild.

**Why one Caddy block with a path split.** `/ws` goes to 3031 and everything
else to 3030. Route it wrong and the symptom is "the live games never connect"
while the site works perfectly — the same shape as the BOTS api/web split
already documented in the Caddyfile.

---

## The games

**Solo (16)** — served by `casino-www`, one HTTP request per bet (or per action,
for the ones that span several):

Dice · Limbo · Mines · Plinko · Wheel · Keno · Hi-Lo · Coin Flip · Scratch Card ·
Blackjack · Roulette · Baccarat · Jacks or Better · Casino War · Sic Bo · Sunset Reels (slots)

**Live (4)** — driven by `casino-realtime`, shared rounds over WebSocket:

- **Crash** — one curve, everyone on it, server-side auto-cashout so a dropped
  connection still pays.
- **Live Roulette** — one wheel, timed rounds, the same bet grid and payouts as
  the solo game.
- **Texas Hold'em** — six-max no-limit, real side pots, 3% rake capped and only
  on pots that see a flop.
- **Live Blackjack** — six-deck shoe dealt to the cut card, so counting works;
  the running count is on screen for everybody.

### Where the code lives

| Layer | Path | Notes |
|---|---|---|
| Solo engines | `src/server/games/*.ts` | Pure. No database, no state, no wallet. |
| Engine contract | `src/server/games/types.ts` | Read this before adding a game. |
| Settlement | `src/server/play.ts` | The **only** place a solo bet moves chips. |
| Wallet | `src/server/wallet.ts` | The **only** place `users.balance` is written. |
| Live games | `realtime/*.mjs` | Plain ESM, no build step. |
| Shared maths | `shared/*.mjs` | Imported by both processes. |

---

## Free tokens

Tokens enter the economy in exactly six ways, and the list is deliberately short
— every one of them is inflation, and a play-money economy with unbounded
inflation stops having stakes within a week.

| Source | Amount | Gate |
|---|---|---|
| Signup | 5,000 | once |
| Safety-net bonus | 1,000 | once a day, only below 2,000 |
| **Daily Cache** | 2,000–40,000 | every 20 hours, everyone |
| **Daily Draw** | 60,000 pool, 3 winners | wagering earns tickets |
| **Weekly Draw** | 400,000 pool, 5 winners | wagering earns tickets |
| Operator adjustment | any | audited, admin only |

**The Cache cooldown is 20 hours, not 24.** A 24-hour timer punishes you for
playing at the same time each day: claim at 19:00 and tomorrow's claim is at
19:00, so sitting down at 18:45 means waiting or drifting later forever. The
streak survives a 44-hour gap, so one missed evening does not wipe two weeks.

**The Cache reward is rolled from the player's own seed pair**, consuming a nonce
like any bet. A free reward drawn from `Math.random()` would be the single
unverifiable number in a product whose whole pitch is that nothing is.

**Sweepstakes entries are not stored.** Tickets are `floor(wagered / 500 tokens)`
computed from `bets` over the window at draw time. A stored counter would be a
second write on the hottest path in the product to hold a derivable number, and
it could drift from the bet history it claims to count. Winners are drawn
**weighted by tickets, without replacement** — more tickets is better odds, never
a guaranteed place, and one entrant cannot take every prize.

The draws are scheduled by `realtime/sweepstakes.mjs`, ticking once a minute.
That process is already always-on; a draw that only fires when someone loads a
page is a draw that happens late, twice, or never on a quiet Tuesday.

---

## Stopping spam

Two layers, and only one of them is real.

**The token bucket in `src/server/play.ts` is the rate limit.** Burst of 8,
refilling at 4/second, per player, checked on every bet and every action on an
open round. Deliberately generous — a fast dice player genuinely bets two or
three times a second, and a limit they can hit by playing normally is a bug.

It lives in memory, so it is per-container and resets on deploy. That is the
right trade: what it prevents is abuse, not fraud (nothing can be won that the
wallet would not have allowed anyway), and a Redis dependency to make it exact
would be new infrastructure for the estate to run. **If a second web container is
ever added, the effective limit doubles.**

**The lever, the reel spin and the deal animations are feel, not security.** The
slot machine is fired by dragging a lever past a threshold rather than tapping a
button, and every game with something to watch holds its controls disabled for a
reveal window (`SETTLE_MS` in `solo-game.tsx`). That makes a bet an act rather
than a click, and stops accidental double-fires — but it is client code, and a
script never touches it. Anyone reasoning about abuse should be looking at the
bucket.

---

## Two rules that hold the whole thing together

### 1. Balances are integer credits. 1 chip = 1 credit — whole tokens only.

A casino multiplies constantly — a 0.5x tie refund, a 2.4x plinko bucket, a
1.87x cashout. In floating point those accumulate error, and the error is
visible because the ledger is summed: the balance stops matching the sum of its
own transactions, and the first person to notice is a player who thinks they
have been robbed.

Multipliers are still real numbers. `applyMultiplier` in `shared/chips.mjs` is
the one place that turns one into whole credits, rounding down.

It was 1 chip = 100 credits originally, so amounts displayed as `1,234.56`.
`src/db/rescale-whole-tokens.sql` moved it to whole tokens by rebuilding every
balance from the **rounded ledger** rather than dividing both — dividing each
separately would have left the cache disagreeing with its own history on any
odd credit. It aborts if a single balance disagrees afterwards.

### 2. The balance is a cache. The ledger is the truth.

Every movement of chips writes a `transactions` row with the signed amount and
the resulting balance, in the **same** database transaction as the balance
change. `/admin` runs the reconciliation query on every load; if a row ever
appears there, something wrote a balance outside the wallet.

The debit's balance check lives in the `UPDATE`'s `WHERE` clause, never in
JavaScript. Read-then-write lets two concurrent bets both pass the check, which
is reachable by double-clicking a bet button on a slow connection.

---

## Provable fairness

Standard commit-reveal:

1. The server generates a 32-byte seed and publishes only `sha256(seed)` before
   you bet.
2. Your client seed mixes in, so no outcome can have been precomputed for a seed
   the server had not seen.
3. A nonce increments per bet.
4. Rotating your seeds **reveals** the old server seed, and every bet made under
   it becomes replayable.

```
bytes  = HMAC_SHA256(key = serverSeed, msg = clientSeed:nonce:cursor)
float  = b0/256 + b1/256² + b2/256³ + b3/256⁴
result = game-specific mapping of those floats
```

Crash, live roulette and the blackjack shoe use a **seed chain**: each round's
client seed is the previous round's revealed server seed, so the house cannot
choose a seed after seeing what has been staked. Poker commits per hand.

### The verifier is a second implementation, deliberately

`src/lib/verify-browser.ts` reimplements the derivation against Web Crypto and
shares no code with `shared/fair.mjs`. A verifier running the same code as the
thing it verifies proves only that the code agrees with itself.

The cost is that the two can drift, so:

```bash
npm run verify:fair
```

runs both over 50 random inputs and asserts they agree on the seed hash, the
float stream, a full 52-card shuffle and the crash curve — then checks the
crash distribution against theory.

**That script has already earned its keep.** The first run reported the house
edge firing on 4.5% of rounds instead of 1%: the curve accumulated seven bytes
(56 bits) in a normal JS number, past the 2^53 mark where a double stops
representing every integer, so the low bits rounded and `value % 100 === 0` hit
far too often. Nothing threw. Only the distribution check found it.

---

## Testing

```bash
npm test              # all three, in order
npm run verify:fair   # the two fairness implementations agree
npm run test:engines  # RTP simulation + rules assertions
npm run test:maxwins  # every tile's "up to Nx" against its paytable
```

**`test:engines` is an RTP simulation, not a unit-test suite**, and that is the
point. A casino engine fails in a way unit tests do not catch: every round looks
plausible, nothing throws, and the only symptom is that over a hundred thousand
rounds the house takes 9% instead of the 1% on the tile — or pays out 500% and
gives the bank away. So it runs each game against real seeds and asserts the
realised return lands in a tight band.

It has already earned its keep three times over. On first run it found:

| Game | Measured | Cause |
|---|---|---|
| Scratch Card | **525% RTP**, 93% hit rate | 7 symbols over 9 panels made three-of-a-kind the *default* state |
| Slots | **45.7% RTP**, 64% hit rate | every symbol paid from three, so most "wins" were worth 0.1x the stake |

Neither was a bad number to nudge — both were structural. Scratch went to ten
flatter-weighted symbols with the three commonest needing four to pay; slots
made its two lowest symbols need four. Both now sit near 95% with a ~35% hit
rate, and **every paying outcome returns more than the stake** — no wins that
lose you money.

`test:maxwins` then caught five tiles advertising max wins their paytables could
not pay (keno claimed 1000x against a 100x table) and one being undersold by two
orders of magnitude (mines peaks at ~5.1M×, not 24,000× — the multiplier is
`C(25,k)/C(25-m,k)`, which is largest in the *middle* of the curve).

Bands are deliberately tight. A loose band is how a broken paytable ships.

Use `scripts/calibrate.ts` when changing a paytable: it reports hit rate and
per-outcome RTP contribution, so payouts get allocated against measured
frequencies rather than guessed.

---

## Running it

### Locally

```bash
npm install
npm run db:up          # Postgres on 5434 (5432 is OTM's, 5433 is Charter's dev)
npm run db:migrate
npm run db:seed        # game_configs, poker tables, blackjack tables
npm run dev            # website        → http://localhost:3030
npm run dev:realtime   # live games     → ws://localhost:3031/ws
```

A game with no `game_configs` row is treated as **disabled**, not defaulted — so
if a tile 404s on its first bet, the seed did not run.

### In the estate

```powershell
cd "F:\OTM Studio\Sites\www"   ; docker compose up -d     # otmnet is external
cd "F:\OTM Studio\Casino"      ; docker compose up -d --build
```

Then, once and by hand:

1. **Cloudflare Tunnel ingress** for both hostnames (Zero Trust dashboard — the
   tunnel is token-run, not a file on the host):
   - `casino.otmstudio.xyz` → `http://caddy:80`
   - `m-casino.otmstudio.xyz` → `http://caddy:80`
2. **Cloudflare Access in front of `m-casino.otmstudio.xyz`.** The panel reads
   across every account and can move chips. The app checks the role on every
   page and every action, so Access is the outer door rather than the only one.
3. **Grant yourself a role** — there is no UI for this on purpose:
   ```bash
   docker compose run --rm casino-migrate npm run admin:grant -- <username> owner
   ```
   Role escalation through the web is how one compromised session becomes
   permanent ownership.

### Health

| Endpoint | Service | Touches |
|---|---|---|
| `/api/health` | casino-www | nothing — this is the container healthcheck |
| `/api/health/ready` | casino-www | Postgres + realtime |
| `/api/health/detailed` | casino-www | both, plus 24h house numbers |
| `/health` | casino-realtime | nothing |
| `/health/ready` | casino-realtime | Postgres |
| `/health/detailed` | casino-realtime | connection and game-loop counts |

**Probe liveness, never readiness.** A healthcheck pointed at `/ready` restarts
the container during a database blip — killing the live Crash round and every
seated poker hand at the moment the service was coping fine without its
dependency. Estate rule; see `Docs/ARCHITECTURE.md`.

To add it to the status page:

```sql
insert into status_components (key, label, probe_url, public, sort_order)
values ('casino', 'Boardwalk', 'http://casino-www:3030/api/health', true, 95),
       ('casino-realtime', 'Boardwalk live games',
        'http://casino-realtime:3031/health', true, 96);
```

---

## Deploys and the live games

A restart abandons whatever round is in flight and **refunds it**:

- Crash and live roulette refund every unsettled bet from `crash_bets` /
  `roulette_bets` — which is why those tables exist at all, since the round
  itself only lives in the realtime process's memory.
- Poker returns every seated stack to its owner's balance.

So a deploy costs a round, never a player's chips. Solo rounds are unaffected:
they live in `active_rounds` in Postgres and resume exactly where they were.

---

## Adding a game

1. An entry in `src/lib/games.ts` — the one catalogue; the lobby, nav, admin
   table and seed all read it.
2. An engine in `src/server/games/`, implementing `InstantEngine` or
   `StatefulEngine` from `types.ts`. Pure: no database, no wallet.
3. Register it in `src/server/games/registry.ts`.
4. A board in `src/components/play/boards/` and an entry in that folder's
   `index.ts`.
5. Redeploy — `casino-migrate` runs the seed, which inserts the
   `game_configs` row. Without it the game is disabled.

For stateful engines, `redact()` is not optional and is not cosmetic: it is what
stops the browser being sent the shoe, the mine layout or the next card.

---

## Signing in to the operator panel

Go to **`m-casino.otmstudio.xyz/login`** and sign in *there*.

A session created on `casino.otmstudio.xyz` will **not** work on the panel: the
cookie is set without a `domain` attribute, so it is host-scoped and never sent
to the other hostname. That is intentional — scoping it to `.otmstudio.xyz`
would send the operator cookie to every hostname in the estate, including ones
this product does not own — but it is the single most confusing thing about the
deployment, so the refusal page now says so in as many words.

Sign-in accepts **either a username or an email address** in the same box. An
`@` is the discriminator, and usernames cannot contain one, so the two
namespaces can never collide.

Roles: an **owner** can grant roles from `/admin/users`, but cannot change their
own and cannot demote the last owner. The bootstrap and lockout escape is still
a shell command, so losing a cookie can never lock the panel:

```bash
docker compose run --rm casino-migrate npm run admin:grant -- <username> owner
docker compose run --rm casino-migrate npm run user:create -- <username> <password> [email] [role]
```

---

## The Pier Kiosk

`/kiosk` lets a player look something up for tokens, and `/admin/kiosk` shows
the operator every search made. It was asked for as a "proxy browser with a
watchdog"; **what it is not** is the load-bearing part.

**There is no address bar, and there must never be one.** A player types a
search *term*. The URL is built server-side from a template against a fixed host
list, so no string a player controls ever reaches the host position of a
request. A box you can type any address into, reachable from the internet, on a
host whose LAN carries Proxmox and four products' databases, is an open proxy
and an SSRF probe — not a feature.

Four guards, all in `shared/kiosk.mjs`:

1. The player never supplies a URL.
2. **Exact** host match. Not `endsWith` — `evil-wikipedia.org` passes that.
3. `https`, port 443, no credentials in the URL, no redirects followed.
4. The resolved address must be public. Private, loopback, link-local, CGNAT,
   multicast, broadcast and IPv4-mapped-IPv6 are all refused.

**Guard 4 is wired as the resolver itself**, not as a check before it. The
tempting shape — resolve, check the address, then fetch by hostname — leaves a
window, because the fetch resolves a second time and hostile DNS can answer
differently. That is DNS rebinding. Passing the filter as Node's `lookup`
option closes the window: it *is* the resolution the socket uses.

`npm test` runs 37 assertions over these guards, **first**, before the RTP
simulations. If one fails, the fix is almost never to loosen the assertion.

**Why its own container.** Not because `casino-www` cannot egress — it can;
an earlier assumption that it could not turned out to be this host's TLS
interception. `casino-kiosk` exists because it holds *nothing*: no
`DATABASE_URL`, no session secret, and no route to Postgres at all (it is not
on `casino-internal`; the connection times out). It is not on `otmnet`, so
neither Caddy nor the internet can reach it. A bug in the fetcher means "fetched
something unintended", not "read the users table".

**Responses come back as plain text.** The fetcher reduces every response to
strings before returning, so no third-party markup is ever held or rendered by
this product.

**This host intercepts TLS.** `NODE_EXTRA_CA_CERTS` points the fetcher at
Norton's interception CA, because outbound HTTPS here is re-signed. The kiosk's
connection to a source is therefore not end-to-end private. That is fine for
public encyclopaedia articles and **must not** be copied anywhere carrying a
secret.

Adding a source is one entry in `SOURCES`. Read the header there first.

---

## Known rough edges

- **`realtime/wallet.mjs` is a second implementation of `src/server/wallet.ts`.**
  The realtime service runs plain Node with no build step and cannot import the
  Next app's `server-only` TypeScript. Both are small, both enforce the same two
  invariants, and both say so at the top. If a third caller ever needs those
  rules, extract them into a shared `.mjs` the way `shared/fair.mjs` already
  works.
- **Roulette splits, streets and corners settle correctly but cannot be placed
  from the UI.** Placing one needs a drag across a chip-sized gap between two
  numbers, which on a phone is a coin flip as to which bet you get.
- **The per-game hold percentage on `/admin` is noisy over 24 hours.** One big
  win on a 500x tile swamps it. It is a smell test, not a measurement.
- **Never interpolate a `Date` into a raw `sql` template.** Drizzle's query
  *builder* encodes Dates correctly; a raw template hands them to postgres.js
  via `unsafe()`, which does no type inference and throws
  `The "string" argument must be of type string... Received an instance of Date`.
  It surfaces as a generic "Failed query" 500 with no clue which query. Pass
  `.toISOString()` and cast: `${since.toISOString()}::timestamptz`. Three pages
  shipped with this and simply would not load. Full note in `src/db/index.ts`.
- **Avatar uploads are stored on the `casino-avatars` volume — back it up with
  the database.** Losing it does not break the site (the generated avatar is the
  fallback) but nothing in Postgres can rebuild the images; the rows hold only
  filenames. The format is sniffed from magic bytes, never from `file.type` or
  the extension, and **SVG is refused** because an SVG can carry scripts.
- **The operator hostname allows by list, not denies by list.** Both the
  Caddyfile block for `m-casino` and `MANAGE_ALLOWED` in `src/middleware.ts`
  name what the panel needs and 404 the rest. Caddy's used to be a deny list
  (`/play*`, `/live*`, …) and had already drifted: every page added since —
  `/kiosk`, `/levels`, `/rewards`, `/me`, `/register` — was being served on
  the operator hostname, invisible only because the middleware allowlist was
  already correct. **Keep the two lists together.** Forgetting an entry now
  gives a 404 on the panel, which is loud and harmless; the old shape silently
  published the whole casino behind the Access policy meant to protect an admin
  surface.
- **Any board that ranks players must use `DISTINCT ON (user_id)`.** The lobby
  rail and the 24h wins board both originally ordered `bets` by multiplier and
  took the top N, which ranks *bets*, not *players* — so one enthusiastic player
  filled every slot with their own name. Each player's best row first, then rank
  those. The inner `ORDER BY` has to lead with `user_id`, which is why it cannot
  be a plain Drizzle `orderBy`.
- **The username-change cooldown is enforced by scanning the audit log.** It is
  honest about intent and it works, but it is a filtered scan of `audit_log` by
  actor and action. Give that table an `(actor_id, action, created_at)` index
  before it grows large.
- **This host's Docker builds cannot run `apk add`.** Norton intercepts outbound
  TLS with its own root, which Alpine's package CDN does not trust, so the
  Dockerfile installs nothing and `certs/interception-ca.crt` (exported from the
  Windows store) is what lets `npm ci` reach the registry. On a machine without
  interception the directory is empty and nothing changes.
- **`houseEdgeBp` does not apply to every game.** Roulette, baccarat, blackjack,
  video poker, keno, plinko, sic bo, slots, war and scratch carry the edge in
  their own payout tables and are seeded at 0. Raising the number there would
  charge the edge twice.
