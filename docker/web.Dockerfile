# syntax=docker/dockerfile:1
# Ashen Wilds web client: Next.js standalone build (repo root is the build context).

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/game-server/package.json apps/game-server/
COPY packages/accounts/package.json packages/accounts/
COPY packages/game-core/package.json packages/game-core/
COPY packages/game-data/package.json packages/game-data/
COPY packages/protocol/package.json packages/protocol/
COPY packages/worldgen/package.json packages/worldgen/
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps/web ./apps/web
# Optional: bake a fixed game server URL (e.g. wss://game.example.com). Leave
# empty and the browser connects to ws://<page host>:8787.
ARG NEXT_PUBLIC_ASHEN_SERVER_URL=""
ENV NEXT_PUBLIC_ASHEN_SERVER_URL=${NEXT_PUBLIC_ASHEN_SERVER_URL} NEXT_OUTPUT=standalone
RUN npm run build -w @ashen/web

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /app/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
