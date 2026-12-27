# The browser's mediator: forward proxy + screen gate.
#
# No dependencies and no build step, deliberately. This is the process standing
# between a human-driven Chromium and a LAN with real infrastructure on it, so
# its supply chain is kept at zero.
FROM node:22-alpine

WORKDIR /app

COPY --chown=node:node browser ./browser
COPY --chown=node:node shared ./shared

USER node

ENV NODE_ENV=production
EXPOSE 3128 8080

HEALTHCHECK --interval=30s --timeout=4s --start-period=5s --retries=3 \
  CMD node -e "require('net').connect(3128,'127.0.0.1').on('connect',()=>process.exit(0)).on('error',()=>process.exit(1))"

CMD ["node", "browser/index.mjs"]
