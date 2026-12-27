<img src="web/public/favicon.svg" width="64" height="64" alt="">

# Boardwalk Casino

A play-money casino with 17 games, four of them live against other players. Tokens are free. They can't be bought or cashed out, and there are no payments anywhere in it.

The pages are on Cloudflare. Everything that matters runs at home: the rules, the random numbers, the balances and the live tables. The two talk through [OSapi](https://github.com/Chupp-Development-Works/OSapi-api-gateway), so no port at home is open to the internet.

![The lobby](docs/lobby.png)

## Contents

- [How it fits together](#how-it-fits-together)
- [What's in it](#whats-in-it)
- [Set it up](#set-it-up)
- [Move your players from the old version](#move-your-players-from-the-old-version)
- [Everyday jobs](#everyday-jobs)
- [Troubleshooting](#troubleshooting)
- [Work on it](#work-on-it)

## How it fits together

```mermaid
flowchart LR
  P([Player]) --> W
  S([You]) -->|Cloudflare Access| G
  subgraph Cloudflare
    W["Pages and a small Worker<br>web/"] -->|key| O[OSapi]
  end
  subgraph Home["Your home server"]
    H[OSapi Home] --> G["casino-gateway<br>port 8090"]
    G --> A["casino-www<br>API and operator panel"]
    G --> R["casino-realtime<br>live games and chat"]
    A --> D[(casino-db)]
    R --> D
  end
  O -->|private tunnel| H
```

| Part | Where | What it does |
| --- | --- | --- |
| `web/` | Cloudflare | The pages players see, and a Worker that passes `/api` and `/ws` on to OSapi. It decides nothing. |
| `casino-www` | Home | Sign-in, bets, balances, and the operator panel on its own address |
| `casino-realtime` | Home | Crash, live roulette, Hold'em, live blackjack and chat |
| `casino-db` | Home | PostgreSQL, with a backup every night. It can't reach the internet, and the internet can't reach it. |
| `casino-gateway` | Home | The only door. It lets in the website's calls, the panel and the browsers' screens. |

If your home server goes down, the site still opens. It says the casino is closed for a moment, and comes back by itself.

## What's in it

**Solo:** Dice, Mines, Plinko, Limbo, Hi-Lo, Ride the Bus, Blackjack, Roulette, Baccarat, Jacks or Better, Sunset Reels, Coin Flip and Scratch Card

**Live:** Crash, Live Roulette, Texas Hold'em and Live Blackjack

**For players**

- Sign in with Google, or with a username and password
- Every result can be checked afterwards, so you don't have to trust the house
- A free cache every 20 hours, and daily and weekly draws
- Levels, a leaderboard, chat rooms and private poker tables
- A real browser to rent for tokens (optional)

**For you,** on the operator panel

- What's running, what isn't, and whether every balance adds up
- A page per player: bets, tokens, mutes, bans, level and role
- Open or close any game, and set its limits
- Chat, email, blocked addresses, and a log of everything staff did

![The operator panel](docs/panel.png)

## Set it up

You need:

- **OSapi 0.10.0 or newer,** both the part at Cloudflare and OSapi Home. Older versions don't let the live games through.
- **A Linux machine at home** with [Docker](https://docs.docker.com/engine/install/), such as a VM. In these steps it's `192.168.1.50`.
- **[Node.js](https://nodejs.org) 22.19 or newer** on the computer you deploy the site from.
- **A [Resend](https://resend.com) account.** It sends new players their sign-up code.

These steps use `casino.example.com` for players and `m-casino.example.com` for the panel. Put your own in their place.

### 1. Start the casino at home

The repository is private, and GitHub doesn't accept your password here. So give the Linux machine a key of its own, which can only read this one repository:

```sh
mkdir -p ~/.ssh
ssh-keygen -t ed25519 -N "" -C boardwalk-server -f ~/.ssh/boardwalk
cat ~/.ssh/boardwalk.pub
```

Copy the line that starts with `ssh-ed25519`. On GitHub, open [this repository's deploy keys](https://github.com/TheDrDano/BoardwalkCasino/settings/keys), select **Add deploy key** and paste it. Leave **Allow write access** off.

Then get the casino and start it:

```sh
git clone -c core.sshCommand="ssh -i ~/.ssh/boardwalk" git@github.com:TheDrDano/BoardwalkCasino.git
cd BoardwalkCasino
cp .env.example .env
nano .env
docker compose up -d --build
```

`.env.example` says what each setting is. In the machine's firewall, let only OSapi Home and your tunnel reach port 8090.

Then make your own account:

```sh
docker compose run --rm casino-migrate npm run user:create -- YOURNAME 'A-LONG-PASSWORD' you@example.com owner
```

To bring players from the old version, [do that first](#move-your-players-from-the-old-version).

### 2. Connect it to OSapi

In OSapi's manager:

1. On the **Backends** tab, add a backend named Boardwalk, with `192.168.1.50:8090`. Wait for **Online**.
2. On the **Routes** tab, open `/api/services/casino/*`. Set **Send it to** to Boardwalk, and leave it on **Key only**. It needs the methods GET, POST, PUT, PATCH and DELETE.
3. On the **Services** tab, make a key for the service Boardwalk Casino that can use only this route. You need it in the next step.

> [!WARNING]
> Never put the key in a file, a chat or a commit. If it was ever in one, revoke it and make a new one.

### 3. Put the site on Cloudflare

On your computer, in a copy of this repository:

```sh
npm ci
npx wrangler login
npm run deploy:web
npx wrangler secret put OSAPI_KEY -c web/wrangler.jsonc
```

The last command asks for the key. Paste it there, and it's stored encrypted at Cloudflare.

If your OSapi isn't at `api.cdworks.us`, change `GATEWAY_URL` in `web/wrangler.jsonc` before you deploy.

Then give the site its address. In Cloudflare, open the Worker **boardwalk-casino** and go to **Settings**, **Domains & Routes**, **Add**, **Custom Domain**. If that name still points to an older version, remove it from the tunnel and delete its DNS record first. The address has to be the same as `CASINO_APP_URL` in `.env`.

### 4. Open the operator panel

1. In your Cloudflare Tunnel, add the hostname `m-casino.example.com` with the service `http://192.168.1.50:8090`.
2. In **Zero Trust**, make an Access application for that hostname that lets in only you.
3. Open it and sign in. Signing in on the player site doesn't sign you in here.

### 5. Turn on Google sign-in

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), make a project and fill in the app's name and your email.
2. Create a client of the type **Web application**.
3. Under **Authorized redirect URIs**, add `https://casino.example.com/api/auth/google/callback`.
4. Put the client ID and secret in `.env`, and run `docker compose up -d`.
5. Under **Audience**, publish the app. It only asks who someone is, so Google doesn't have to review it.

The Google button appears by itself. Google never connects to an existing account just because the email matches: that player signs in with their password once and connects Google on their account page.

### Rented browsers (optional)

These are six Chromium containers that players rent by the minute. Each can use a gigabyte of memory or more.

```sh
docker compose --profile browsers up -d --build
```

Add `b-casino.example.com` to the tunnel, with the same service as the panel, and set it as `CASINO_BROWSER_HOST`. The name is also in `browser/policies` and `docker-compose.yml`, so change it there too.

## Move your players from the old version

This copies accounts, balances and history. The old version isn't changed, so you can go back.

**On the old machine,** stop the parts that write, and make the copy:

```sh
docker stop casino-www casino-realtime
docker exec casino-db pg_dump -U casino -Fc -f /tmp/casino.dump casino
docker cp casino-db:/tmp/casino.dump casino.dump
docker cp casino-www:/var/boardwalk/avatars avatars
```

**Copy** `casino.dump` and the folder `avatars` to the new machine, into `BoardwalkCasino`. **There,** before you start the rest:

```sh
docker compose up -d --wait casino-db
docker compose cp casino.dump casino-db:/tmp/casino.dump
docker compose exec casino-db pg_restore -U casino -d casino --clean --if-exists --no-owner /tmp/casino.dump
docker compose up -d --build
docker compose cp avatars/. casino-www:/var/boardwalk/avatars
docker compose exec -u root casino-www chown -R node:node /var/boardwalk
```

The panel's overview says whether every balance adds up. After that, delete `casino.dump` from both machines, because it holds everyone's email address.

## Everyday jobs

| To do this | Run this |
| --- | --- |
| Update the home server | `git pull && docker compose up -d --build` |
| Update the site | `git pull && npm ci && npm run deploy:web` |
| See what's running | `docker compose ps` |
| Read the log | `docker compose logs -f casino-www casino-realtime` |
| Stop it | `docker compose stop` |
| Give someone a role | On their page in the panel |
| Get back into the panel | `docker compose run --rm casino-migrate npm run admin:grant -- YOURNAME owner` |
| List the backups | `docker compose exec casino-backup ls -lh /backups` |

A restart never costs anyone tokens. Bets in a live round are given back, and so are stacks at a poker table. Solo rounds go on where they were.

The backups are on the same machine as the database. Copy them somewhere else now and then, together with the volume `casino-avatars`.

**Cloudflare's free plan** allows 100,000 Worker requests a day for your whole account. Loading pages is free. Each bet is a request to this Worker and one to OSapi, and a live table is one connection, however long someone plays.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| "The casino is closed for a moment" | Is Boardwalk **Online** on OSapi's **Backends** tab? If it is, look at its **Problems** tab. `access_denied` means the key is wrong. |
| Solo games work, live games don't connect | Update OSapi **and** OSapi Home to 0.10.0 or newer, and check that the route accepts `GET`. |
| "Wrong origin" when signing in | You're on another address than the Worker's own. Open the address in `CASINO_APP_URL`. |
| Google says `redirect_uri_mismatch` | The address in the Google console has to match `CASINO_APP_URL` exactly, with `/api/auth/google/callback` behind it. |
| No sign-up code arrives | The panel's overview says if email isn't set up. The code is in `docker compose logs casino-www` until it is. |
| The panel says "Nothing here" | `CASINO_MANAGE_HOST` has to be the exact hostname in your tunnel. |

## Work on it

```sh
npm ci
npm run setup           # a database in Docker on port 5434, with the games in it
CASINO_MANAGE_HOST=m-casino.localhost npm run dev
npm run dev:realtime
npm run dev:web
```

The last three each need a terminal. The site is on `http://localhost:3000`, and the panel on `http://m-casino.localhost:3030`. Make accounts with `npm run user:create -- NAME PASSWORD`, and add an email address and `owner` behind it for the panel.

| Folder | What's in it |
| --- | --- |
| `web/` | The public site and its Worker |
| `src/app/` | The API and the operator panel |
| `src/components/` | What both are built from |
| `src/server/` | Rules, balances, accounts |
| `realtime/` | The live games |
| `shared/` | Used by all of them: fairness, limits, levels, poker hands |
| `browser/` | The rented browsers and the filter in front of them |

| Test | What it checks |
| --- | --- |
| `npm test` | Every game's real return over hundreds of thousands of rounds, fairness, roulette, email and the browser filter |
| `npm run test:live` | Live tables with random play: no token is ever made or lost |
| `npm run test:accounts` | Who gets into which account, with Google and without |
| `npm run typecheck` | Both sites |

`test:live` and `test:accounts` need a database you can throw away. How the casino works inside, and how to add a game, is in [docs/ENGINEERING.md](docs/ENGINEERING.md).

This repository is private, and has no license for others to use it.
