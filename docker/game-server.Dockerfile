# syntax=docker/dockerfile:1
# Ashen Wilds authoritative game server (repo root is the build context).
# Runs the TypeScript source through tsx; only production dependencies are installed.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/game-server/package.json apps/game-server/
COPY packages/accounts/package.json packages/accounts/
COPY packages/game-core/package.json packages/game-core/
COPY packages/game-data/package.json packages/game-data/
COPY packages/protocol/package.json packages/protocol/
COPY packages/worldgen/package.json packages/worldgen/
RUN npm ci --omit=dev --workspace @ashen/game-server --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps/game-server ./apps/game-server

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8787 ASHEN_DATA_DIR=/data
COPY --from=deps --chown=node:node /app /app
# file-store fallback location when DATABASE_URL is not set
RUN mkdir -p /data && chown node:node /data
USER node
WORKDIR /app/apps/game-server
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/main.ts"]
