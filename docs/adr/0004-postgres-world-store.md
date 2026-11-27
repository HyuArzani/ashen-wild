# ADR 0004: PostgreSQL world store and Docker deployment

## Status

Accepted, 2026-11-27.

## Context

The game server stored each world as a JSON file (M6). Running the project on
another machine should need only Docker, and hosted play needs a real
database. The owner wants PostgreSQL that can also be a Supabase project.

## Decision

- `WorldStore` is an async interface (`load`, `save`, `close`). Two
  implementations: JSON files (default, used by tests and `npm run dev:server`)
  and PostgreSQL (`apps/game-server/src/pg-store.ts`, driver `pg`).
- The server picks PostgreSQL when `DATABASE_URL` is set. Supabase is plain
  Postgres, so it needs no separate code path: its connection string and
  `DATABASE_SSL=require` are enough.
- One row per world in `ashen_worlds`, keyed by `world_<template>_<seed>`, with
  the whole `WorldSave` in a `jsonb` column. Loads go through the existing
  save migration chain, so the database never needs a schema change when the
  save format moves forward. The table is created on boot from
  `apps/game-server/sql/001_worlds.sql`.
- Row level security is enabled with no policies. On Supabase this keeps the
  table out of reach of the anon and authenticated API keys; the server
  connects as the owner and bypasses RLS. On plain Postgres it has no effect.
- `require` encrypts without verifying the certificate chain because
  Supabase's CA is not in Node's default trust store; `verify` plus
  `DATABASE_CA_CERT` gives full verification. `sslmode` in the URL is removed
  so `DATABASE_SSL` alone decides.
- Each room queues its writes so they land in order, and the room manager
  waits for an unloading room's final write before loading the same world
  again.
- Docker: `docker/web.Dockerfile` builds a Next.js standalone bundle;
  `docker/game-server.Dockerfile` installs only the server workspace's
  production dependencies and runs the TypeScript source with `tsx`.
  `compose.yaml` adds a `postgres:17` container; `compose.supabase.yaml` runs
  the two apps against `DATABASE_URL`.
- The browser derives the game server URL from the page host
  (`ws://<host>:8787`) unless `NEXT_PUBLIC_ASHEN_SERVER_URL` is baked in, so
  one image works from any machine on the network.

## Consequences

- A world save is rewritten whole every 30 s. Fine for 2 to 4 players; split
  into per-player rows or add compaction if saves grow (backlog M9).
- The live database test runs only when `TEST_DATABASE_URL` is set; CI should
  provide one (for example the compose `db` service).
- Running TypeScript through `tsx` in production avoids a build step at the
  cost of a slightly slower start. A bundled build can replace it later
  without changing the image interface.
