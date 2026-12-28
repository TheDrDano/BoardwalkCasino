# syntax=docker/dockerfile:1
#
# Three images from one build:
#   builder   also runs the database migrations
#   runner    casino-www, the API and the operator panel, port 3030
#   realtime  casino-realtime, the live games, port 3031
#
# The public site isn't in here. That's web/, and it goes to Cloudflare.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM node:22-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Doesn't need the database: every page and route is worked out when it's asked for.
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3030 HOSTNAME=0.0.0.0
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
# Docker makes a volume's folder as root unless it's in the image already, and then the first
# profile picture someone uploads can't be saved.
RUN mkdir -p /var/boardwalk/avatars /var/boardwalk/browsers && chown -R node:node /var/boardwalk
USER node
EXPOSE 3030
# Not /api/health/ready: that one asks the database, and a hiccup there is no reason to restart.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3030/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# Not from the standalone output. Next only packs what Next imports, and this isn't part of it.
FROM node:22-alpine AS realtime
WORKDIR /app
ENV NODE_ENV=production REALTIME_PORT=3031 REALTIME_HOST=0.0.0.0
COPY --from=builder --chown=node:node /app/realtime ./realtime
COPY --from=builder --chown=node:node /app/shared ./shared
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules/ws ./node_modules/ws
COPY --from=builder --chown=node:node /app/node_modules/postgres ./node_modules/postgres
USER node
EXPOSE 3031
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3031/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "realtime/server.mjs"]
