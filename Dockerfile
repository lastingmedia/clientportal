# syntax=docker/dockerfile:1
# Multi-stage build: dependencies -> build -> a small runtime image running the Next.js standalone server
# as an unprivileged user. NOTE: written for this project but not built on the machine it was developed
# on (no Docker there); the standalone bundle it packages was run and tested directly. Build it once in CI
# before relying on it.

FROM node:24-bookworm-slim AS base
WORKDIR /app

FROM base AS deps
# compilers only as a fallback if a native module has no prebuilt binary for this platform
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY scripts/copy-pdfjs-assets.mjs scripts/copy-pdfjs-assets.mjs
RUN npm ci

FROM base AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 DATA_DIR=/data
RUN mkdir /data && chown node:node /data
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
# backup / restore / mail:test / storage:migrate run inside the container: `docker compose exec app node scripts/backup.mjs`
COPY --from=build --chown=node:node /app/scripts ./scripts
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# SIGTERM (docker stop) is handled: the worker lease is released and SQLite is checkpointed before exit
CMD ["node", "server.js"]
