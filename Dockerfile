# syntax=docker/dockerfile:1
#
# Boardwalk — the play-money casino.
#
# TWO RUNTIME TARGETS FROM ONE BUILD:
#
#   runner    casino-www       Next.js, port 3030
#   realtime  casino-realtime  plain Node WebSocket service, port 3031
#
# They are separate containers because the realtime engine has no build step and
# must not share a failure domain with the website — a crash in the poker loop
# should not take the lobby down. See the header of realtime/db.mjs.
#
# NEXT_PUBLIC_* are inlined into the client bundle at BUILD time, so they are
# build args. Changing one needs `--build`, not a restart.
#
# ============================================================================
# NOTHING HERE RUNS `apk add`, AND THAT IS DELIBERATE.
# ============================================================================
#
# This host sits behind TLS interception that Alpine's package CDN does not
# verify against ("certificate verify failed" from dl-cdn.alpinelinux.org), so
# any `apk add` fails the build outright. Rather than pin a CA bundle into the
# image or drop to `--no-verify`, the two things it was fetching are simply not
# needed:
#
#   curl  -> the healthcheck is `node -e fetch(...)`. Node 22 has global fetch,
#            and the runtime is already in the image.
#   tini  -> `init: true` on each service in docker-compose.yml. Docker supplies
#            its own init, which reaps zombies and forwards SIGTERM exactly as
#            tini did — and the realtime service's shutdown handler depends on
#            receiving that signal, so this is load-bearing, not cosmetic.
#
# The `node` user (uid 1000) already exists in the official image, so there is
# no adduser to run either.

# ============================================================================
# certs/ — THE LOCAL HTTPS INTERCEPTION CA
# ============================================================================
#
# This host runs Norton, which man-in-the-middles outbound TLS with its own root
# ("CN=Norton Web/Mail Shield Root"). Windows trusts that root, so `npm install`
# works on the host — but a container has its own trust store and does not, so
# `npm ci` inside the build fails. It fails BADLY: npm reports
# "Exit handler never called!" rather than a certificate error, which sends you
# looking for an npm bug instead of a proxy.
#
# certs/interception-ca.crt is that root, exported from the Windows store:
#
#   $c = Get-ChildItem Cert:\LocalMachine\Root |
#          Where-Object { $_.Subject -like "*Norton Web/Mail Shield Root*" } |
#          Select-Object -First 1
#   $b64 = [Convert]::ToBase64String($c.RawData, "InsertLineBreaks")
#   "-----BEGIN CERTIFICATE-----`r`n$b64`r`n-----END CERTIFICATE-----" |
#     Set-Content Casino\certs\interception-ca.crt -Encoding ascii
#
# On a machine with no interception the directory is empty, NODE_EXTRA_CA_CERTS
# points at a file that is not there, and Node prints a warning and carries on —
# so this is portable rather than a local-only hack.
#
# It only affects BUILD stages. Neither runtime image gets it: the containers
# talk to Postgres and to each other over the Docker network, and nothing they
# do at runtime goes through the proxy.

# ---------- deps ----------
FROM node:22-alpine AS deps
WORKDIR /app
COPY certs/ /certs/
ENV NODE_EXTRA_CA_CERTS=/certs/interception-ca.crt
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts

# ---------- builder ----------
# Also the image the migrate/seed container runs from: those go through tsx
# against src/, which the standalone runtime output does not carry.
FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /certs /certs
ENV NODE_EXTRA_CA_CERTS=/certs/interception-ca.crt
COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG NEXT_PUBLIC_APP_URL=https://casino.otmstudio.xyz
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL

# Empty means "same origin, /ws", which is what the Caddy deployment uses —
# Caddy path-routes /ws to casino-realtime, so there is no second hostname to
# configure and no CORS to get wrong.
ARG NEXT_PUBLIC_REALTIME_URL=
ENV NEXT_PUBLIC_REALTIME_URL=$NEXT_PUBLIC_REALTIME_URL

# Extra hosts permitted to submit Server Actions, comma separated. Read by
# next.config.ts at build time and frozen into the standalone output.
ARG CASINO_ALLOWED_ORIGINS=
ENV CASINO_ALLOWED_ORIGINS=$CASINO_ALLOWED_ORIGINS

# Every route is server-rendered on demand and the build never queries Postgres,
# so this succeeds with the database down.
RUN npm run build

# ---------- runner: the website ----------
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3030 \
    HOSTNAME=0.0.0.0

# `output: "standalone"` emits a trimmed node_modules plus server.js.
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

# THE AVATAR DIRECTORY MUST EXIST IN THE IMAGE, OWNED BY THE RUNTIME USER.
#
# Docker mounts a named volume's root as ROOT. If the path is created by the
# mount rather than by the image, the container drops to `node` and the first
# upload fails with EACCES — at the moment a player clicks Upload, and only
# then. Anchory hit exactly this with its media volume; the fix is the same.
RUN mkdir -p /var/boardwalk/avatars && chown -R node:node /var/boardwalk

USER node
EXPOSE 3030

# LIVENESS, NOT READINESS. /api/health touches nothing; /api/health/ready calls
# Postgres and must never be a container healthcheck, or a database blip
# restarts a process that was coping fine without it.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3030/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]

# ---------- realtime: the live games ----------
# Deliberately NOT built from the standalone output. Next traces only what Next
# imports, so the WebSocket half would silently lose its dependencies. This
# target copies exactly what the service needs and nothing else.
FROM node:22-alpine AS realtime
WORKDIR /app
ENV NODE_ENV=production \
    REALTIME_PORT=3031 \
    REALTIME_HOST=0.0.0.0

# The engine and the modules it shares with the web app. `shared/` is plain
# .mjs with JSDoc types precisely so both processes can run the same file — see
# the header of shared/fair.mjs.
COPY --from=builder --chown=node:node /app/realtime ./realtime
COPY --from=builder --chown=node:node /app/shared ./shared
COPY --from=builder --chown=node:node /app/package.json ./package.json

# Only the two runtime dependencies this process actually uses.
COPY --from=builder --chown=node:node /app/node_modules/ws ./node_modules/ws
COPY --from=builder --chown=node:node /app/node_modules/postgres ./node_modules/postgres

USER node
EXPOSE 3031

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3031/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# `init: true` in compose is what makes SIGTERM reach this process: the shutdown
# handler tells connected clients why they are being disconnected and closes the
# Postgres pool cleanly, rather than every player seeing "connection lost".
CMD ["node", "realtime/server.mjs"]
