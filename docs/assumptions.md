# Assumptions log

Values and interpretations the documentation pack left open. Each is marked
`ASSUMPTION` in code. Confirm or change here first, then in code.

## M0 (contracts)

| Area | Assumption | Where |
| --- | --- | --- |
| Package manager | npm workspaces (pnpm is not installed on the dev machine). | `package.json` |
| Structure kits | Recipes for campfire, workbench, storage box and raft output a kit item (`campfire_kit` etc.) that is consumed on placement. The raft kit places the `raft_dock` structure. | `game-data/content/items.ts` |
| Inventory | 20 main slots, 5 hotbar slots, 16 storage-box slots. | `game-core/constants.ts`, `structures.ts` |
| Equipment | MVP equipment slots are `main_hand` and `body` only (02_GDD §8 allows this). | `game-core/state.ts` |
| Interaction range | 48 world units; tile size 32 units; chunk activation radius 2 chunks. | `game-core/constants.ts` |
| Movement | Base speed 140 units/s. Diagonal input is a unit vector, enforced in `player:move`. | `protocol/commands.ts` |
| Starvation | 60 s grace at zero hunger, then 0.5 health/s. | `game-core/constants.ts` |
| Stamina | Regenerates 20/s outside actions. | `game-core/constants.ts` |
| Dusk warning | 90 s before night. | `game-core/constants.ts` |
| Death | 8 s respawn delay; cache lasts one in-game day (18 min); 25% of eligible stacks dropped. | `game-core/constants.ts` |
| Reconnect | 90 s grace; empty rooms unload after 120 s. | `game-core/constants.ts` |
| Resource nodes | Harvest counts, harvest durations and regrowth timers. Tool bonus multiplies yield (1.5x axe on trees, 1.5x/2x knife on plants). | `game-data/content/resource-nodes.ts` |
| Enemies | Speeds, ranges, telegraph/recovery timings, skill points on first kill. | `game-data/content/enemies.ts` |
| Reinforced club | Damage 24, durability 90 (not specified in 05 §3). | `game-data/content/items.ts` |
| Herbal tonic | Restores 30 health. Cooked meat restores 30 hunger and 10 health. Berry 10 hunger, mushroom 8, raw meat 6. | `game-data/content/items.ts` |
| Abilities | Quick Harvest: 10 s, 1.5x speed, +1 yield. Herbal Ward: 6 s, 96 unit radius, 4 health/s. | `game-data/content/characters.ts` |
| Recipe unlocks | "Gather milestone" = `first_gather`; "Discover shoreline POI" = discover `shipwreck`; "Discover iron" = first `iron_ore` pickup; "Build raft" = `raft_built` milestone. | `game-data/content/recipes.ts` |
| Milestones | Skill point values per milestone (0 to 2). | `game-data/content/milestones.ts` |
| Island sizes | Hearth 96 to 128 tiles square, Greenveil 112 to 160; guaranteed node minimums sized for two players. | `game-data/content/islands.ts` |
| Spawn safety | 20 tile enemy-free radius on Hearth Isle, 14 elsewhere. | `game-data/content/islands.ts` |
| POIs | Footprints, 24 to 32 tile spacing, loot amounts; `ancient_root` is non-MVP (guarded, sentinel may be cut). | `game-data/content/pois.ts` |
| Join codes | 6 characters, uppercase without 0/O/1/I. | `protocol/messages.ts` |
| World seed | Unsigned 32-bit integer. | `worldgen/index.ts` |
| Map discovery | Stored per island as a base64 bitset of cells; cell size recorded in the save. | `game-core/state.ts` |
| Travel | Party-wide; the save records one `activeIslandId`. | `protocol/save.ts` |
| Weather | Persisted as `weather: 'clear'` only; real weather is P1. | `game-core/state.ts` |
| Chunk state | "Modified chunk state" is saved as a list of tile overrides; M2 may refine. | `protocol/save.ts` |
| Content ids in state | Runtime state and saves type content ids as snake_case strings, not the game-data enums, so game-core stays dependency-free. Commands do use the enums. The server resolves ids against the catalogue. | `game-core/state.ts` |

## M2 (world generation)

| Area | Assumption | Where |
| --- | --- | --- |
| Terrain classes | `deep_water`, `shallow_water`, `sand`, `grass`, `forest_floor`, `rock`. Deep water and rock block movement; shallow water is walkable shoreline; sand, grass and forest floor are buildable. | `worldgen/terrain.ts` |
| Island size | Template size range rounded to a multiple of the 32-tile chunk (96 or 128 for Hearth). Islands are square. | `worldgen/island.ts` |
| Land shape | Elliptical radial falloff plus 4-octave value noise; only the largest landmass is kept; the outer 3 tiles are always water. Forest covers 30% of Hearth land and 50% elsewhere; the highest 8% of land is rock. | `worldgen/terrain.ts` |
| Spawn | Buildable tile nearest the island centre with a flat 6x6 grass/forest camp area. | `worldgen/placement.ts` |
| Docks | Up to 3 sand tiles touching water, reachable from spawn, at least width/4 apart; validation requires at least 2. | `worldgen/placement.ts` |
| POIs | Random slots on buildable reachable tiles, outside 60% of the spawn safe radius, spaced per template; the shipwreck must be coastal and may overlap shallow water. Non-MVP POIs that fail to place are skipped silently. | `worldgen/placement.ts` |
| Resource density | Nodes per reachable land tile: trees 0.02, branches 0.006, flint/stone 0.004 (near rock), fiber 0.008, berries 0.005, herbs 0.004, iron 0.002 (near rock). Guaranteed minimums fall back to any buildable tile. One tile of spacing between nodes. | `worldgen/placement.ts` |
| Enemy zones | One zone per ~900 reachable tiles (min 2), radius 6, at least 14 tiles apart and outside the safe radius plus 6. Gloam mites spawn in packs of 2 to 3. POI guardians sit on the POI interact tile. | `worldgen/placement.ts` |
| Retries | A layout failing validation is re-rolled with the attempt number salted into the island seed, up to 12 attempts; the passing attempt is stored in metadata. | `worldgen/island.ts` |
| Fog of war | Discovery cells are 4x4 tiles; a cell is revealed when its centre is within the reveal radius. Visible = within any viewer's radius this tick. | `worldgen/discovery.ts` |
| Node ids | Deterministic per island: `island_0:node:17`; saves store only nodes whose state differs from generation. | `worldgen/types.ts` |

## M1 (browser and Phaser foundation)

| Area | Assumption | Where |
| --- | --- | --- |
| Versions | Next.js 16 (App Router, Turbopack), React 19, Phaser 3.90 (Phaser 4 exists but the docs lock Phaser 3). | `apps/web/package.json` |
| Styling | CSS modules with palette tokens in `globals.css`; no Tailwind. | `apps/web/src/app` |
| Canvas scaling | Phaser `Scale.RESIZE` fills the viewport; the camera zoom (1x to 2.5x) is chosen so about 14 tiles fit the shorter screen edge. Aspect ratio is never distorted. | `IslandScene.applyZoom` |
| Desktop keys | WASD/arrows move, J attack, Space dodge, E interact, Q ability, F use hotbar item, C crafting, I bag, M map, R rotate / Enter place while building, Esc settings. Remapping is P1. | `IslandScene.setupKeyboard` |
| Touch | Joystick bottom-left, Attack/Dodge/Interact/Ability bottom-right, 10% dead zone; shown when the primary pointer is coarse, overridable in settings. | `TouchControls.tsx` |
| Portrait policy | Portrait and landscape both use the same layout for now; the explicit release policy (02/04) is deferred to M8 after device testing. | `PlayClient.tsx` |
| Animation states | Placeholder states idle, walk, gather, attack, dodge, hit, death, respawn, ability are distinct motions on the generated sprite; real sprite sheets arrive in M8. | `IslandScene.renderPlayer` |
| Vision | Reveal and visibility radius 10 tiles around the player; fog cells are 4x4 tiles. | `IslandScene.ts` |
| Audio | Settings shell only (master, music, ambience, effects persisted in localStorage); no sounds are played yet. | `SettingsPanel.tsx` |
| Local simulation | M1/M2 run a single-player simulation in the scene using the same pure rules (`stepPosition`, `revealAround`) the server will use in M6. | `IslandScene.update` |

## M3 (interaction, resources, inventory)

| Area | Assumption | Where |
| --- | --- | --- |
| Interaction range | 64 world units (two tiles) from the player to the node's tile centre; the nearest node in range is the highlighted target. | `game-core/constants.ts`, `IslandScene.updateTarget` |
| Tool selection | The best matching tool anywhere in the inventory is used automatically (highest tier, then power, then durability), so touch players never have to equip before gathering. Hotbar slots are quick-use references, not the held item. | `game-core/inventory.ts` |
| Tool wear | One durability point per harvest; a tool at zero is removed and the player is told. | `game-core/harvest.ts` |
| Yield rolls | Uniform integer in [min, max]; bonus tool multiplies and floors (min 1); ability bonus yield adds to the first listed yield. | `game-core/harvest.ts` |
| Full inventory | Yields are rolled, then checked against capacity; if any item would not fit the whole harvest is refused and nothing is consumed. | `game-core/harvest.ts` |
| Gather timing | `harvestSeconds` divided by the character passive multiplier when the node has the matching tag; movement is locked while gathering and moving out of range cancels it. | `IslandScene.tryInteract` |
| Idempotency | Every harvest carries a command id; a ledger of the last 512 ids ignores repeats. | `game-core/ledger.ts` |
| Depletion visual | Depleted nodes stay in place at 40% alpha, grey, 85% scale; timer nodes regrow from the local world clock. | `IslandScene.refreshNodeVisual` |
| Character | Rowan is used locally until character select (M7). | `IslandScene.ts` |
| Inventory UI | Tap-to-select then tap-to-place (works for mouse and touch); Split moves half a stack; item icons are category-tinted glyphs until real icons arrive in M8. | `InventoryPanel.tsx` |

## M4 (survival and crafting)

| Area | Assumption | Where |
| --- | --- | --- |
| Sim module | All M4/M5 rules live in `game-core` as pure functions over an `IslandSim` value: `applyCommand` for intents, `stepSim` for time. The browser's `LocalSim` and the M6 server call the same two functions. Content reaches the rules through the structural `SimContent` interface, so `game-core` still never imports `game-data`. | `game-core/sim/*` |
| Hunger | Drains 1 point per 90 s; at 0 the player has a 60 s grace, then loses 0.5 health/s until they eat. Eating resets the grace. | `game-core/vitals.ts` |
| Stamina | Regenerates 20/s except while gathering or dodging. | `game-core/vitals.ts` |
| Eating | `F` (or the Use button) consumes one unit from the selected hotbar slot; health from food is multiplied by Mira's passive. Eating at full hunger still consumes the item. | `sim/commands.ts` |
| Clock | 720 s day + 360 s night; the first 90 s of the day segment is dawn and the last 90 s dusk (the dusk warning window). New worlds start just after dawn so the first dusk arrives after about 10.5 min. In-game time maps the full cycle onto 24 h from 06:00. | `game-core/clock.ts` |
| Night | Ambient light ramps to 0.25 at night; the client darkens with a vignette that never obscures the screen centre. Enemies detect players from 1.5x farther at night. Campfire light (radius from content) lifts the local light back to full. | `NightVignette.tsx`, `sim/step.ts`, `structures.lightAt` |
| Stations | A structure counts as a station when the player is within 96 units (1.5x interaction range) of its footprint centre; `hand` is always available. | `sim/commands.ts` |
| Crafting | Atomic: unlock, station and ingredients are validated, ingredients removed, then the output added; if the output does not fit nothing is consumed (scenario 6). Crafting is instant; `craftTimeSeconds` is kept in content for a later progress bar. | `game-core/crafting.ts` |
| Placement | The ghost sits 1.5 tiles ahead of the player; `R` rotates, `Enter`/attack/interact confirms, `Esc` cancels. Every footprint tile must be buildable and free of nodes/structures and the footprint centre within 96 units. Placing consumes one kit item. A campfire becomes the respawn point. | `game-core/structures.ts`, `IslandScene.renderPlacement` |
| Storage | Storage boxes open a two-grid panel; moves are whole-slot swaps between the two containers, closed automatically when the player walks out of reach. | `StoragePanel.tsx`, `structures.moveBetweenPlayerAndStorage` |
| Autosave | IndexedDB (`ashen-wilds/worlds`, key `world:<template>:<seed>`), written 4 s after a mutation and at least every 30 s, plus on page hide. `/play?seed=..&island=..` resumes automatically; `&new=1` starts fresh; the home page lists saved worlds. Terrain and enemies are not saved: terrain regenerates from the seed, enemies respawn from zones on load. | `lib/saveStore.ts`, `protocol/sim-save.ts` |

## M5 (combat and enemies)

| Area | Assumption | Where |
| --- | --- | --- |
| Attack | Melee arc of 135 degrees, 56 units, 0.45 s cooldown; the best weapon in the inventory is used automatically (unarmed = 5). Damage is multiplied by the character's melee multiplier and rounded. One durability per swing that hits. | `game-core/combat.ts` |
| Dodge | 0.3 s burst at 2.6x speed with 0.2 s of invulnerability, costs 25 stamina; the direction is the current input or the facing. | `game-core/combat.ts` |
| Armor | The best armor in the inventory reduces damage by its fraction (floor, min 1) and wears by one per hit. | `game-core/combat.ts` |
| Enemy AI | idle → patrol → detect → telegraph → attack → recovery → return, plus retreat for lungers below 30% health. Chargers rush 220 units at 3x speed and recover twice as long on a miss; lungers hop 70 units at 2.5x; guardians slam (70 unit circle) or sweep (180 degree arc, 80 units). Leashing home heals to full. Telegraphs are drawn as ground shapes in colour and outline. | `game-core/enemy-ai.ts`, `IslandScene.drawTelegraph` |
| Spawning | Each zone spawns `count` enemies at random unblocked points inside its radius on load; dead enemies respawn in their zone after 300 s. | `game-core/enemy-ai.ts` |
| Drops | Rolled per drop entry on death and left in a ground cache at the corpse that any player can recover with Interact. | `sim/commands.ts` |
| Death | On death 25% of each non-bound, non-durable stack goes into a death cache at the body (recoverable with Interact, expires after 1080 s); the player respawns at the camp (or island spawn) after 8 s with full health and at least half hunger. The Respawn button is on the overlay; after 24 s the sim respawns automatically. | `sim/death.ts`, `sim/step.ts` |
| Hit feedback | Player: red flash, floating damage number, brief camera shake (off with reduced motion). Enemy: red tint, floating number, health bar once damaged. | `IslandScene.handleEvent` |

## M6 (online co-op)

| Area | Assumption | Where |
| --- | --- | --- |
| Shared host | `WorldHost` (protocol package) generates islands on demand, owns the `WorldSim` and the rule context, and maps to/from saves. The browser's solo mode and the server drive the same class, so outcomes cannot diverge. | `protocol/world-host.ts` |
| Transport | Raw `ws` per ADR 0001, protocol v2: `client:hello` (create / code / reconnect), `server:welcome` with join code + reconnect token, per-client `server:delta` at 10 Hz whose `self` is the recipient's full player, `server:event` relaying game-core `SimEvent`s verbatim plus session events, full `island:snapshot` on join, reconnect and travel. | `protocol/messages.ts`, `events.ts`, `sim-schemas.ts` |
| Auth | Anonymous client-minted userId in localStorage plus a server reconnect token; rejoining by code with a known userId resumes the slot. No accounts in MVP (ADR 0002). | `docs/adr/0002-prototype-auth.md`, `web/lib/identity.ts` |
| Movement | Clients send `player:move` input (≤ 20 Hz, coalesced); the server applies it with the same `movePlayer` rule each tick. The local player is predicted and softly corrected (snap above 48 units); remote entities render about 100 ms behind the latest two samples. | `web/game/NetSession.ts`, `game-server/src/room.ts` |
| Reconnect | 90 s grace (SIMULATION constant). Unacked commands are replayed with their original ids and deduped by the ledger. After the grace the player is parked out of the sim and restored on the next join by userId. | `game-server/src/room.ts` |
| Persistence | The server saves each world as one JSON document every 30 s, before every travel, on unload and on SIGTERM; creating a room with the same seed and template resumes it. With `DATABASE_URL` set the document is a `jsonb` row in `ashen_worlds` (Postgres or Supabase, ADR 0004); otherwise a file under `ASHEN_DATA_DIR`. Writes are queued per room so an older save never lands after a newer one, and a world being unloaded finishes its final write before it can be loaded again. | `game-server/src/store.ts`, `pg-store.ts` |
| Discovery | Fog-of-war discovery is per browser online (the server sends a fresh map); the solo save persists it per island. | `web/game/LocalSession.ts` |

## M7 (progression, respawn, island travel)

| Area | Assumption | Where |
| --- | --- | --- |
| Character select | Chosen on the home page (persisted in localStorage) and sent in `client:hello`; solo passes `?character=`. | `web/components/NewWorldForm.tsx` |
| Skills | `skill:unlock` spends milestone skill points on one of the character's three nodes. Effects: harvest speed and healing multipliers stack multiplicatively with passives; durability preserve chance skips tool wear; active duration scales ability duration; reveal nodes marks matching nodes within the radius on the map. No respec in MVP. | `game-core/skills.ts`, `IslandScene.publishMap` |
| Raft dock | `raft_kit` places a 3×2 `raft_dock`; at least one footprint tile must be a generated shoreline dock tile. Placing it grants `raft_built`. | `sim/commands.ts` |
| Travel | Interact at the dock opens a destination list (known islands: Hearth Isle, then Greenveil Isle). Travel moves every player on the island (party sails together), removes the raft from the source and moors it beside the first free dock tile of the destination; players land on a passable tile next to it. Reaching any island other than the first grants `second_island_reached`. The source island is saved before the transition (scenario 11). Travel is rejected while dead, out of reach, for unknown destinations and for duplicate command ids. | `game-core/sim/world.ts` |
| Respawn point | Follows the party on arrival unless a campfire was placed elsewhere. | `game-core/sim/world.ts` |
| World clock | Every loaded island advances every tick so the shared clock stays in sync; empty islands cost little because enemies only patrol. | `game-core/sim/world.ts` |
| Second island gate | Greenveil carries herbs, mushrooms and the iron vein; the tier-2 pickaxe gap (open question 1) still applies. | content |

## M8 (polish and release candidate)

| Area | Assumption | Where |
| --- | --- | --- |
| Art | 42 hand-written SVG masters under `apps/web/public/assets/<category>/<snake_case>.svg` (03 §12), rasterised by Phaser's SVG loader at 2× and drawn at 0.5 for crispness; a flat-shape stand-in is drawn for any key whose SVG fails to load. One extruded tileset is composed at runtime from the six ground/water tiles to hide seams. Item icons stay as the `ItemGlyph` React component. | `web/game/assets.ts`, `textures.ts` |
| Animation | Required states (idle, walk, gather, attack, dodge, hit, death, respawn, ability) are procedural poses computed per frame from the sim state with one foot anchor; authored sprite sheets are backlog M12. Remote players and enemies use the same pose functions. | `web/game/sprites.ts` |
| VFX budget | Particle caps come from `effectBudget(hints, reducedMotion)`: reduced motion 48 particles and no ambient effects; low-power devices (≤4 cores, ≤4 GB, or Save-Data) 120; touch 220; desktop 400. Telegraphs render above the night layer so fog never hides them. | `web/game/fx.ts` |
| Audio | Everything is synthesised with Web Audio (ADR 0003); no assets. Music state: danger or night → night theme, dusk → dusk, else exploration; danger holds 8 s after the last enemy tell. Master volume 0 suspends the context. Timbres and levels have not had a listening pass. | `web/game/audio/*` |
| Accessibility | Settings add UI scale (0.85–1.4, CSS `zoom` on the overlay layer), reduced flash (separate from reduced motion), hold-or-tap interaction, and remappable desktop keys (arrows and F stay fixed; Escape, Tab and modifiers are not bindable). Rebinds apply live through a settings subscription. The settings overlay states that the island keeps living while it is open; nothing pauses, solo or online. | `web/lib/keybindings.ts`, `settings.ts`, `IslandScene.setupKeyboard` |
| Tab resume | Phaser stops its frame loop while hidden and every step is clamped to 0.05 s, so a solo island effectively waits; online the server keeps going and the next snapshot reconciles. The resume toast says which. | `web/components/PlayClient.tsx` |
| Mobile policy | Landscape recommended, portrait supported with a stacked HUD. Touch controls hide while any panel is open; panels become full-width sheets with a sticky ≥44 px Close on screens ≤600 px wide or ≤520 px tall. Verified on an emulated iPhone 13 only. | `README.md`, panel CSS modules |
| Save migration | No shape change since schema 1, so the version stays 1; an explicit migration chain (`MIGRATIONS` keyed by the from-version, identity steps for additive bumps) is in place and tested with a real v1 fixture. Unknown newer versions are rejected. | `protocol/save.ts`, `save-migration.test.ts` |
| Abuse limits | Commands: 30 per second per slot (existing). Lobby creation: 5 per minute per remote address and 200 loaded rooms per server, configurable; resuming an already loaded world never counts. | `game-server/src/limits.ts`, `server.ts` |
| Performance | `npm run perf` samples the in-game fps counter on desktop, a 4× CPU-throttled phone profile and a 6× one. Measured on this machine: 60 / 59 / 57 fps at the 10th percentile against budgets of 55 / 30 / 24, with first-frame load under 1.8 s. The sim stress test steps four players on two islands at well under 5 ms per 20 Hz tick. Real low-end hardware was not available. | `tools/perf-probe.ts`, `tools/sim-stress.test.ts` |

## Open questions for the design owner (doc gaps, not resolved in code)

1. **No tier-2 pickaxe exists.** 05 §5 says `iron_vein` needs "Pickaxe tier 2" but 05 §3/§4 define no such tool or recipe, so iron ore, iron ingot and the reinforced axe are unreachable. Code keeps the doc value. Suggested fix: add a `reinforced_pickaxe` recipe at the workbench, or lower `iron_vein` to tier 1.
2. **Mushroom has no source.** 05 §2 lists `mushroom` ("shaded ground") and 05 §9 lists mushrooms on Greenveil, but 05 §5 defines no node. Suggested fix: add a `mushroom_cluster` node to Greenveil.
3. **Iron ingot has no recipe.** 05 §2 says "Workbench/furnace future"; the reinforced axe needs 2 ingots. Suggested fix: a workbench `iron_ingot` recipe from 2 iron ore for MVP, or defer the reinforced axe.

