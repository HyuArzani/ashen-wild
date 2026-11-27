# ASHEN WILDS --- Documentation Pack

**Version:** 1.0\
**Status:** Approved concept baseline\
**Genre:** 2D island-based survival adventure / crafting / action co-op\
**Target:** Responsive browser game\
**Primary stack:** Next.js + TypeScript + Phaser 3

## Document index

1.  `01_PRD.md` --- product vision, audience, requirements, MVP, success
    criteria.
2.  `02_GAME_DESIGN_DOCUMENT.md` --- moment-to-moment gameplay, systems,
    world, combat, progression, content.
3.  `03_ART_STYLE_GUIDE.md` --- vector art direction, camera, asset
    rules, animation, UI, prompts.
4.  `04_TECHNICAL_DESIGN.md` --- architecture, multiplayer model, world
    generation, persistence, data contracts.
5.  `05_GAME_DATA.md` --- initial data catalogue and balancing values.
6.  `06_DEVELOPMENT_TASKS.md` --- milestones, task breakdown,
    dependencies, definition of done.

## Product decisions (locked baseline)

-   Online mode: 2--4 player co-op.
-   Camera: angled top-down 2D.
-   Art: clean, expressive, hand-crafted vector illustration (not pixel
    art).
-   World: archipelago of separate islands connected by boats/rafts and
    travel routes.
-   Death: respawn with limited penalties; no permanent character
    deletion.
-   Combat: real-time action combat with movement, attacks, dodge,
    telegraphs, and enemy AI.
-   Platform: responsive desktop and mobile browsers.
-   Progression: both crafting/equipment progression and character skill
    progression.

## How an implementation AI must use this pack

-   Treat these documents as the source of truth.
-   Implement in milestone order; do not attempt the entire game in one
    pass.
-   Do not silently change locked decisions, network authority, data
    schemas, or scope.
-   If a requirement is ambiguous, document the assumption and ask
    before changing the baseline.
-   Keep gameplay rules in framework-independent TypeScript modules.
    Phaser renders and gathers input; React renders menus and overlays.
-   Multiplayer must be server-authoritative. A local single-player
    simulation may be used during early milestones, but the interfaces
    must preserve the server-authoritative model.
-   All content values should be data-driven rather than hard-coded in
    scene code.
-   Use original assets. Do not copy Don't Starve characters, art,
    names, UI, sounds, or proprietary content.

## Recommended implementation sequence

M0 design/data contracts → M1 browser/game foundation → M2 island world
→ M3 interaction/inventory → M4 survival/crafting → M5 combat/enemies →
M6 co-op networking → M7 progression/respawn/persistence → M8 responsive
polish/content QA.

The first playable milestone should be small but complete: one starter
island, two characters, basic gathering, crafting, one night cycle,
three enemy archetypes, campfire, death/respawn, and a two-player co-op
session.

## Run with Docker

Requires Docker with Compose v2. Nothing else needs to be installed on the
machine: Node, the database and the build all run in containers.

```bash
cp .env.example .env        # optional; the defaults work
docker compose up --build   # PostgreSQL + game server + web client
```

Open http://localhost:3000. Other devices on the same network can open
`http://<this machine's IP>:3000`: the browser reaches the game server on the
same host at port 8787, so allow ports 3000 and 8787 through the firewall.
Worlds are stored in the `pgdata` volume and survive restarts. Stop with
`docker compose down`; `docker compose down -v` also deletes the saved worlds.

### Supabase instead of the local database

1. In the Supabase dashboard, open Connect and copy the session pooler
   connection string (port 5432; it works over IPv4). The direct connection
   also works where IPv6 is available.
2. Put it in `.env` as `DATABASE_URL` and keep `DATABASE_SSL=require`.
3. Run `docker compose -f compose.supabase.yaml up --build`.

The game server creates its table on first boot
(`apps/game-server/sql/001_worlds.sql`, also safe to paste into the Supabase
SQL editor). The table has row level security enabled with no policies, so
Supabase's public API keys cannot read or change saves; the server connects as
the database owner. The same `DATABASE_URL` works without Docker:
`DATABASE_URL=... DATABASE_SSL=require npm run dev:server`.

### Configuration

| Variable | Used by | Default | Meaning |
| --- | --- | --- | --- |
| `DATABASE_URL` | game server | unset | Postgres connection string. Unset means JSON files under `ASHEN_DATA_DIR`. |
| `DATABASE_SSL` | game server | `disable` | `disable`, `require` (encrypted), or `verify` (also checks the certificate). |
| `DATABASE_CA_CERT` | game server | unset | Path to a CA file for `verify`. |
| `DATABASE_POOL_MAX` | game server | `5` | Maximum database connections. |
| `ASHEN_DATA_DIR` | game server | `apps/game-server/data` | File store directory when no database is set. |
| `PORT` | both | `8787` server, `3000` web | Listen port inside the container. |
| `NEXT_PUBLIC_ASHEN_SERVER_URL` | web build | unset | Fixed game server URL, for example `wss://game.example.com`. Baked in at build time. Unset means `ws://<page host>:8787`. |
| `WEB_PORT`, `SERVER_PORT`, `POSTGRES_PORT` | compose | `3000`, `8787`, `5432` | Host ports. If you change `SERVER_PORT`, also set `NEXT_PUBLIC_ASHEN_SERVER_URL` and rebuild. |

## Repository layout (M0)

``` text
apps/
  web/           # Next.js 16 + Phaser 3 client: menu, play route, HUD, touch controls, map
  game-server/   # authoritative Node process (M6); JSON-file or Postgres world store
packages/
  game-core/     # ids, balance constants, runtime state schemas (zod only)
  game-data/     # content catalogue: items, recipes, nodes, enemies, islands...
  protocol/      # PROTOCOL_VERSION, commands, events, messages, save schema
  worldgen/      # PRNG, noise, terrain, placement, chunks, fog of war, validation
docs/
  adr/           # architecture decision records
  assumptions.md # values the docs left open, with the chosen defaults
tools/           # repo-level tests and dev tools (`npm run island -- <seed> [template]`)
```

Commands: `npm install`, `npm run typecheck`, `npm test`, `npm run check`,
`npm run dev:web` (Next dev server), `npm run build:web`, `npm run smoke`
(Playwright browser checks against a running build on port 3100),
`npm run dev:server`. Node 22+, npm workspaces, strict TypeScript, Zod 4,
Vitest. Shared packages export TypeScript source directly; apps compile them.

Play (desktop): WASD/arrows move, J attack, Space dodge, E interact/gather,
Q ability, F use the selected hotbar item, 1-5 select hotbar, C crafting,
K skills, I bag, M map, R rotate and Enter place while building, Esc back.
Every key except Esc, F and the arrows can be remapped in Settings > Controls
(bindings are `KeyboardEvent.code` values in `apps/web/src/lib/keybindings.ts`;
binding a key already in use swaps the two actions).
Solo worlds autosave to IndexedDB per seed and island; `/play?seed=S&island=T`
resumes, `&new=1` starts fresh, `&character=mira` picks the character.

Accessibility (Settings, persisted in localStorage): UI scale 85-140% (one
`--ui-scale` on the play root scales HUD, panels and text), reduced motion
(no camera shake / wobble), reduced screen flash (hit flashes become outlines
and text), tap or hold for gather/interact, touch control size and opacity.
Vitals, recipe and party states always carry text or a marker in addition to
colour. The settings overlay never pauses: online the expedition continues,
solo the island keeps living while it is open. A backgrounded tab pauses the
solo loop (Phaser stops its frame loop and each step is clamped to 0.05 s, so
the clock never jumps); on return a toast reports how long you were away.

Mobile policy (02 §15, 06 scenario 12): landscape is recommended and portrait
is supported. In portrait the HUD stacks (vitals left, buttons wrapping right)
and the touch controls keep the bottom corners. Touch controls never overlap a
panel: while any panel is open they are hidden, and panels sit above them. On
screens narrower than 600 px or shorter than 520 px every panel (inventory,
crafting, storage, map, skills, settings) becomes a full-width sheet with a
sticky header whose Close button is at least 44 px tall and never covered.
Touch targets are 48 px or larger. `npm run smoke` checks both orientations.

Online co-op: run `npm run dev:server` (WebSocket on port 8787, saves under
`apps/game-server/data/`), then "Host online" on the home page and share the
6-character join code; friends use "Join with code". The web app reads
`NEXT_PUBLIC_ASHEN_SERVER_URL` (default `ws://localhost:8787`). Solo and
online run the same `WorldHost` from `@ashen/protocol`.

Versioning contracts: `PROTOCOL_VERSION` (wire), `SAVE_SCHEMA_VERSION`
(persisted worlds, migrated by `migrateWorldSave`), `GENERATOR_VERSION`
(world generation output), `CATALOGUE_VERSION` (content ids). Each is bumped
independently and recorded in every save.

Performance: `npm run perf` (with `npm run build:web` and `npx next start apps/web -p 3101`
running) prints fps for desktop and two CPU-throttled phone profiles;
`PERF_STRICT=1` fails the run when a profile misses its budget.
`npx vitest run tools/sim-stress.test.ts` profiles the server tick.
