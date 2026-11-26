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

## Repository layout (M0)

``` text
apps/
  web/           # Next.js 16 + Phaser 3 client: menu, play route, HUD, touch controls, map
  game-server/   # authoritative Node process (M6); M0 boots and validates data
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
Solo worlds autosave to IndexedDB per seed and island; `/play?seed=S&island=T`
resumes, `&new=1` starts fresh, `&character=mira` picks the character.

Online co-op: run `npm run dev:server` (WebSocket on port 8787, saves under
`apps/game-server/data/`), then "Host online" on the home page and share the
6-character join code; friends use "Join with code". The web app reads
`NEXT_PUBLIC_ASHEN_SERVER_URL` (default `ws://localhost:8787`). Solo and
online run the same `WorldHost` from `@ashen/protocol`.

Versioning contracts: `PROTOCOL_VERSION` (wire), `SAVE_SCHEMA_VERSION`
(persisted worlds, migrated by `migrateWorldSave`), `GENERATOR_VERSION`
(world generation output), `CATALOGUE_VERSION` (content ids). Each is bumped
independently and recorded in every save.
