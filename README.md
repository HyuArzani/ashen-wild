# ASHEN WILDS --- Documentation Pack

**Version:** 2.0\
**Status:** Direction update 2026-11-30 (docs); code is at the 1.0 M8 baseline\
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
7.  `07_WIKI.md` --- wiki feature content baseline: lore and reading
    reference for bosses, enemies, items, resources, weapons, skills.
8.  `docs/adr/` --- architecture decision records; `docs/assumptions.md`
    --- values the docs left open, with the chosen defaults;
    `docs/open-questions.md` --- every design choice still awaiting the
    owner's answer, in one list.
9.  `docs/team.md` --- how the agent team works: orchestrator, backend
    engineer, frontend engineer, game artist and QA (defined in
    `.claude/agents/`; the art method is `.claude/skills/game-asset/`),
    file ownership, the milestone loop and QA reports in `docs/qa/`.

## Direction 2.0 (2026-11-30)

The product moves from "host a private room for friends" to a server
of persistent, listed worlds:

-   Sign in with an account or continue as guest; identity is issued by
    the server (ADR 0005).
-   A world directory lists worlds other players created; join one with
    a free slot (cap 1--4 set by the creator) or create your own.
-   Every world has the same objectives: defeat the Ashen Warden, or
    reveal 100% of the map. Progress shows in the directory.
-   Worlds are 3--5 random islands with a guardian boss each, roaming
    boss events, a final boss and rolled loot.
-   Leaving and returning always spawns at your checkpoint; a 4-slot
    satchel carries items between worlds.
-   A built-in wiki generated from the game data.

Milestones M9--M17 in `06_DEVELOPMENT_TASKS.md` deliver this. M0--M8
(the 1.0 MVP) are implemented and verified.

## Product decisions (locked baseline)

-   Entry: account or guest sign-in; persistent public/private worlds
    in a directory; player cap 1--4 per world (2.0).
-   Online mode: up to 4 player co-op per world.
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
-   Objectives: every world ends by final boss or 100% map; shared
    progress; 10-minute Aftermath to collect and pack, then the world is
    destroyed. No character level: satchel gear, gems and gold are the
    progression (2.0).
-   Accounts create worlds; guests only join (2.0).
-   Continuity: per-player checkpoints and a 4-slot cross-world satchel
    (2.0).
-   Wiki: generated from game data, never hand-copied numbers (2.0).
-   Roster: 10 characters with 20 Paths and 19 bosses (guardian pools,
    7 roaming, 2 finals, affixes) specified in 02 §5, 05 §6 and §13
    (2.0).
-   Defence: structures have health; Refuge Hut hideout and Signal
    Beacon for calling backup (02 §23).
-   Enhancement: boss-dropped gems raise weapons, armor and tools to
    +9 at a randomly placed blacksmith; higher bands roll for success;
    each world's smith has a rolled gold price and bonus; gold comes
    from boss purses split by damage share (02 §25, §26).
-   Encounter calendar: bosses spawn on a fixed world schedule (nightly
    at 23:00 game time, high tide every 6 real hours, blood moon every
    seventh night) (02 §24).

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
polish/content QA (all done) → M9 accounts → M10 world directory → M11
checkpoints → M12 satchel, in parallel with M13 archipelago → M14 bosses
→ M15 objectives; then M16 wiki, M18 four more characters, M19 boss
pools, roaming pool and affixes, M21 crafting ladder, M22 defence and
refuge, M20 characters III and Paths, M23 encounter calendar, M25 gold, M24 gems and blacksmith, and M17 hardening last.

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
| `ASHEN_DATA_DIR` | game server, web | `.ashen-data` at the repository root | File store directory when no database is set. Both processes must use the same one: the web app writes `users.json`, `worlds.json` and `members.json`; the game server writes `saves/` and `presence/`. |
| `ASHEN_TICKET_SECRET` | game server, web | development default outside production | HMAC secret for sign-in tickets, 32 characters or more, the same value for both. Required when `NODE_ENV=production` (`next start`, Docker). |
| `ASHEN_COOKIE_SECURE` | web | unset | `true` or `false` forces the session cookie's `Secure` flag. Unset, it follows the request: set for https (or `X-Forwarded-Proto: https`), not for plain http on a LAN. |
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
  protocol/      # PROTOCOL_VERSION, commands, events, messages, save schema, auth API schemas
  accounts/      # server-only: users, sessions, argon2id, sign-in tickets (M9)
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
K skills, I bag, B satchel, M map, R rotate and Enter place while building, Esc back.
Every key except Esc, F and the arrows can be remapped in Settings > Controls
(bindings are `KeyboardEvent.code` values in `apps/web/src/lib/keybindings.ts`;
binding a key already in use swaps the two actions).
Solo play left the UI in M10; `/play?mode=solo` remains as an unlinked
path for the perf probe and smoke checks until M17 decides its fate.

Sign-in (M9): `/` is the sign-in page (email and password, or Continue
as guest); the menu is `/home`; `/home` and `/play` need a session. A
guest can create an account later from Settings without losing
anything; a guest who signs out loses that guest account. Accounts are
stored in Postgres when `DATABASE_URL` is set, else in
`ASHEN_DATA_DIR/users.json`.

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

World directory (M10): run `npm run dev:server` (WebSocket on port 8787).
`/home` is the directory: All worlds (public, open first), My worlds and
Create (accounts only; guests can join). A world has a cap of 1--4
players online; a private world is joined with its 6-character code
under "Join with code". `/play?world=<id>` enters a joined world.
Checkpoints (M11): touch a waystone (two or three per island) or place
a campfire to set where you respawn and where you stand when you
return; Settings > Leave world frees your seat and keeps your bag.
Satchel (M12): four stacks travel with the account between worlds;
pack them in the Leave world dialog, unpack near a waystone, your
campfire or the starting shore (B), and see them in the directory
header. The
web app reads `NEXT_PUBLIC_ASHEN_SERVER_URL` (default
`ws://localhost:8787`). `npm run smoke` needs the same `ASHEN_DATA_DIR`
and `ASHEN_TICKET_SECRET` as the running web server. The browser
never sends an identity: it exchanges its session cookie for a
60-second signed ticket (`/api/auth/ticket`) and sends that in every
hello, reconnects included. One account holds one live connection per
world; opening the world in a second tab moves the session there.

Archipelago (M13): a new world rolls a plan of 3--5 islands from its
seed: Hearth first, then Greenveil, Murkmire, Frostglass or Cinder in
rising threat, ending on Frostglass or Cinder. The directory shows the
island count. Murkmire has poison pools (herbal tonic wards them),
Frostglass is cold away from firelight (warming stew), Cinder has heat
vents that telegraph before they burst. Worlds made before M13 keep
their two islands. `npm run island -- <seed>` renders all five
templates.

Bosses (M14): every island has a guardian in its lair (Thornback
Matriarch, Verdant Stalker, Mire Hulk, Rime Colossus, Ember Wyrm). Its
first kill in a world drops the island relic; it returns two in-game
days later. The final island stays off the travel panel until two
guardians have fallen. Roaming bosses (Gloam Mother at night, Drowned
Marauder, Hollow Colossus by day) are announced to the whole world and
leave at dawn or dusk; they never come within 20 tiles of a waystone or
campfire. Bring every other island's relic to the Final Gate (select it
in the hotbar and interact) to open it and fight the Ashen Warden. Every
boss attack is telegraphed for at least 0.8 s. Versions: protocol 8,
save schema 5, generator 3, catalogue 3.

Versioning contracts: `PROTOCOL_VERSION` (wire), `SAVE_SCHEMA_VERSION`
(persisted worlds, migrated by `migrateWorldSave`), `GENERATOR_VERSION`
(world generation output), `CATALOGUE_VERSION` (content ids). Each is bumped
independently and recorded in every save.

Performance: `npm run perf` (with `npm run build:web` and `npx next start apps/web -p 3101`
running) prints fps for desktop and two CPU-throttled phone profiles
(`npm run perf -- <template>` picks the island, `PERF_BOSS=1` adds a
worst-case boss telegraph and every boss ground effect);
`PERF_STRICT=1` fails the run when a profile misses its budget.
`npx vitest run tools/sim-stress.test.ts` profiles the server tick.
