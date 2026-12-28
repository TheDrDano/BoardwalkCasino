# How Boardwalk works inside

The things that aren't obvious from the code. How to set it up is in the [README](../README.md).

## Two rules that hold everything together

**Tokens are whole numbers.** A casino multiplies all the time, and with fractions the errors add up until a balance no longer matches its own history. `applyMultiplier` in `shared/chips.mjs` is the only place that turns a multiplier into tokens, and it rounds down.

**The history is the truth, and the balance is a copy of it.** Every change writes a row in `transactions` in the same database transaction as the new balance. Only two files do that: `src/server/wallet.ts`, and `realtime/wallet.mjs` for the live games. The panel's overview compares the two on every load.

The check whether someone has enough is in the `WHERE` of the `UPDATE`, never in JavaScript. Otherwise two bets at the same moment could both pass it, and a double click is enough for that.

## A call, from click to answer

1. The page asks its own address, such as `POST /api/play/dice`.
2. The Worker (`web/worker/index.mjs`) checks that the request came from this site, adds the OSapi key and the visitor's address, and passes it on.
3. OSapi checks the key, and OSapi Home sends the call to `casino-gateway`.
4. `gateway/Caddyfile` takes `/api/services/casino` off, and sends `/ws` to the live games and `/api` to the API.
5. `src/server/play.ts` takes the stake, plays the round and pays out, in one database transaction.

Things to know when you change any of this:

- **The origin check is in the Worker,** because OSapi and home only ever see the Worker. The Worker then removes `Origin`, or OSapi would compare it with its own list.
- **The visitor's address is in `X-Casino-Client-IP`.** Between two domains, Cloudflare replaces the usual header with one address for all Workers. The sign-in limits would then lock everyone out together.
- **`/manage` checks the casino account and its role** on every page and in every action. A login from Cloudflare Access in front of it is optional, and the Worker checks that one (`web/worker/access.mjs`).
- **The panel's files are under `/manage/_next`,** because the public site has a `/_next` of its own at the same address. That's `assetPrefix` in `next.config.ts`.
- **The panel and the site are one website to a browser.** A script that gets into a player page could use the panel as you. So never show players' text as HTML, and keep scripts from other sites out.
- **`/api/browser/*` and the detailed health pages** are for the containers. Caddy doesn't let them through.

## Provable fairness

1. The server makes a secret seed and shows only its hash before you bet.
2. Your own seed is mixed in, so the server can't have picked a result for you.
3. A counter goes up with every bet.
4. When a seed is replaced, the old one is shown, and every bet made with it can be played again.

```text
bytes  = HMAC_SHA256(key = serverSeed, message = clientSeed:nonce:cursor)
float  = b0/256 + b1/256² + b2/256³ + b3/256⁴
```

**A seed can't be replaced while a round is open.** That would show the rest of the deck.

Live rounds use the previous round's revealed seed as the client seed, so the house can't choose one after seeing the bets. Poker commits per hand.

`src/lib/verify-browser.ts` works the results out a second time and shares no code with `shared/fair.mjs`, on purpose. A check that runs the same code as the thing it checks proves nothing. `npm run verify:fair` makes sure they agree.

## Where tokens come from

| Source | Amount | When |
| --- | --- | --- |
| Signing up | 5,000 | Once |
| Safety net | 1,000 | Once a day, below 2,000 |
| Daily Cache | 2,000 to 40,000 | Every 20 hours |
| Daily draw | 60,000 for 3 winners | Betting earns tickets |
| Weekly draw | 400,000 for 5 winners | Betting earns tickets |
| Staff | Any | Logged |

Tickets aren't stored. They're counted from `bets` when the draw happens. A level that staff set never adds to what someone wagered, for the same reason: made-up turnover would end up in the draws and the leaderboard.

## The live games

Rounds live in the memory of `casino-realtime`, and every bet is also in the database until it's settled. On start, it gives back all that wasn't.

- **Everything is locked in the same order:** the seat or bet first, then the player. The other way around causes deadlocks, and `persist()` in `realtime/db.mjs` tries again if one happens anyway.
- **The last pot takes what's left after rounding,** so the pots and the rake always add up to what was bet.
- **Someone who drops out keeps their seat for 60 seconds.** Then their hand is stood or folded, and their stack goes back to them.
- **Clients get "ends in", not a time,** because clocks on phones are wrong.

`npm run test:live` plays hundreds of random hands against a real database and counts every token.

## House edge

The number in the panel is only used by Dice, Limbo, Mines, Hi-Lo, Coin Flip and Ride the Bus. All others have it in their payouts.

`npm run test:engines` plays each game many thousands of times and checks what it pays back. Unit tests can't find a broken paytable: every single round looks fine. Keep its limits tight. Use `scripts/calibrate.ts` when you change a paytable.

## Limits

The one on bets is in `src/server/play.ts`: 8 at once, and then 4 a second for each player. Those on signing in are in `src/server/limits.ts`. Both are in memory, so a second `casino-www` would double them.

The slot lever and the time that cards take to land are for the feel of it. They don't protect anything.

## Add a game

1. Add it to `src/lib/games.ts`. The lobby, the panel and the database all start from that list.
2. Write the rules in `src/server/games/`. Read `types.ts` first. No database and no balances in there.
3. Register it in `src/server/games/registry.ts`.
4. Draw it in `src/components/play/boards/`, and add it to `index.ts` there. Its picture for the lobby goes in `src/components/play/pictures.tsx`.
5. Deploy both parts. `casino-migrate` adds its limits. Without those the game stays closed.

If a game has more than one step, `redact()` decides what the browser gets to see. Leave something out of it, and players can read the next card.

## The rented browsers

Someone else's browsing happens inside your network, so the rules here matter most.

- `CASINO_BROWSERS` is the only place that says how many there are. The filter and the router find them through Docker's DNS (`browser/members.mjs`), and the app asks the router which ones answer.
- They aren't started per player, because that needs the Docker socket, and whoever holds that is root on the machine. An unrented one has Chromium switched off, so a lot of them cost little.
- Every container asks every few seconds whose browser it should be (`browser/services/browser-agent`), and saves, empties and loads itself until that's so. The app only starts and ends sessions. Don't add messages to a container that have to arrive at the right moment.
- A container says which session it wants to save or load, but never which container it is: the filter reads that off the connection. A page in a browser can't talk to the agent's address, because it can't send the header.
- Until a container has let go of an ended session, nobody else gets it, and the player can't open another one. Otherwise they'd get their browser from before the last visit.
- The browsers are on a network of their own that leads only to the filter, `casino-browser-proxy`. Never give one another network or a port.
- The filter refuses every private address, and does so as part of the name lookup itself (`shared/netguard.mjs`). Checking first and connecting afterwards would leave a gap for a name that changes its answer in between.
- `npm test` checks this first. If that fails, don't loosen the test.

## Easy to get wrong

- **Never put a `Date` straight into a raw `sql` template.** Use `${date.toISOString()}::timestamptz`. Otherwise the query fails with an error that doesn't say why.
- **Rank players, not bets.** A list of best wins needs `distinct on (user_id)`, or one lucky player fills it.
- **A form action clears its form,** also when it was refused. That's why the panel's forms submit by hand (`src/components/admin/form.tsx`).
- **Constants can't come from a `"use client"` file into a server page.** They arrive as something else, without an error.
- **Text on a colour that stays the same at night** (a yellow button, a card) is `text-navy`, not `text-ink`. The colours for day and night are in `globals.css`.
- **Profile pictures are files,** in the volume `casino-avatars`. The type is read from the file itself, and SVG is refused because it can hold scripts.
- **Health checks ask whether the program is alive,** not whether the database is. A short database problem is no reason to restart a poker table.
