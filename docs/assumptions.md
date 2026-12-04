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

## Direction 2.0 (2026-11-30, docs only; code unchanged)

Decisions made while rewriting the pack. Each is a design choice the
owner can overturn before the milestone that implements it.

| Area | Assumption | Where |
| --- | --- | --- |
| Auth | Self-hosted email + password (argon2id) and guest accounts in Postgres; no hosted provider so Docker Compose works offline. OAuth is P1. | ADR 0005, 04 §13 |
| Ticket | 60 s HMAC ticket on `client:hello`; secret from env. | 04 §13 |
| World cap | Creator picks 1--4; sim cap stays 4. A 1-player private world replaces offline solo. | 02 §17 |
| Ownership | Creator has no simulation power; owner tools (rename, cap, kick, ban) are P1. | 02 §17 |
| Checkpoint | Per player, not per party; kinds: spawn, waystone, own campfire; rejoin ignores the saved position. As built (M11): activation by interact only (48 units); placing a campfire always sets it, and an owned campfire can be re-set from the campfire panel; only the active waystone glows; a missing entity falls back to the island spawn; the checkpoint island decides respawn and rejoin, travel no longer moves it; a new member starts on Hearth Isle; a player who left while dead returns alive. Waystones: 2 per island, 3 from 128 tiles, first within 12 tiles of a dock, spacing 40 tiles relaxed down to 0; older worlds gain them on load (generator 2 accepts 1). | 02 §18, 04 §15 |
| Seats (M11) | Online means connected; Leave world parks at once; the 90 s grace keeps seat and position but yields the seat to a newcomer when the world is otherwise full. | 04 §15 |
| Satchel | 4 stacks (not 4 single items); the UI offers pack only in the Leave world dialog (the server accepts it any time while seated, and packed items stay packed if the player then stays); unpack within 48 units of any waystone, an owned campfire or the island spawn, alive only; whole stacks, no merging or splitting; equipped items pack and are unequipped; relics, kits, `warden_heart` and bound items excluded; guests have a satchel. A transfer is applied only if its key is in the world save; replay history is 200 transfers per account on files; an unreadable satchel file refuses transfers. | 02 §18, 05 §18, 04 §15 |
| Completion | Either primary objective starts a 10 real-minute Aftermath (no joins, drops and satchel packing open), then the world is destroyed; nothing is recorded on the profile; final boss drops scatter and are first-come among players who damaged it; offline members get nothing. | 02 §21, 04 §16 |
| Guests | Can join any open world, cannot create one. | 02 §16, 04 §14 |
| World lifetime | No delete; a fixed lifetime (week/month) is deferred. | 02 §17, 06 §3b |
| Character level | None. Skill points and Paths are per world and die with it; carried progress is satchel gear, gems and gold. | 02 §16 |
| Map % | Discoverable land cells on all islands of the world, including unreached islands. | 02 §4, §21 |
| Archipelago | 3--5 islands (40/40/20), Hearth first, final island Cinder or Frostglass, no repeats. | 02 §19 |
| Final dock | Visible after two guardians are defeated; gate needs every relic. | 02 §19 |
| Bosses | Guardians respawn after 2 in-game days (relic once); roaming bosses 2--3 days in then every 1.5--3 days, leave at dawn; health x1.6 with 4 players. | 02 §20, 05 §13 |
| Boss numbers | All HP, damage and timings in 05 §13--14 are first-pass tuning for 2 players. | 05 §13 |
| 1.0 open questions | Reinforced pickaxe at the workbench (no iron); iron ingot smelted at the campfire; `mushroom_cluster` node. | 05 §4, §5 |
| Wiki | Public, nothing hidden; statically generated from game-data; lore in `game-data/content/lore`. | 02 §22, 04 §17 |
| World directory (M10) | File store has the full directory; cap counts online seats (HTTP advisory, hello authoritative); API stores only the seed and the room generates the save; 1.0 saves dropped; join with code via `POST /api/worlds/lookup` (20 per user per 10 min); 10 creations per account per day; owner joins as their profile character and cannot be banned; private code listed for the owner only; presence stale after 30 s; `objectives` null until M15. | 04 §14, ADR 0005 |
| Offline mode | `LocalSession` leaves the UI in M10 and is kept for tests until M17 decides. | 06 M10, M17 |
| New characters | Bram, Tessa, Kael, Ysolde keep the Rowan/Mira shape (one passive, one active, one weakness, 3 skills). New effect kinds needed in `game-data/schemas.ts`: `damage_taken_multiplier` (vs boss/elite), `brace` (self reduction + cc immunity + taunt radius), `ally_damage_reduction`, `terrain_move_speed`, `map_flare` (reveal + mark), `reveal_pois`, `conditional_melee_multiplier` (telegraph/recovery), `snare_projectile` (root / boss slow), `hunger_drain_multiplier`, `drop_reroll_chance`, `hearth_regen`, `hazard_resistance`, `temporary_light`, `craft_refund_chance`, `max_health`. Each is server-side and none creates items. | 02 §5, 05 §6, §11 |
| Guardian pools | Each island rolls pool A or B at 50/50 from the seed; both pools drop the same island relic. | 05 §13 |
| Roaming pool | The world rolls 3--4 of 7 roaming bosses at creation; Castaway Revenants need an Abandoned Camp on that island, Mirror Shade an Overgrown Shrine. | 05 §13 |
| Final pool | Final boss is fixed by the final island template: Cinder → Ashen Warden, Frostglass → Glass Sovereign. | 05 §13 |
| Affixes | 30% chance of one affix per guardian; affixes never shorten telegraphs. | 05 §13 |
| Wave 3 characters | Nell, Garrick, Sunniva, Piet; Garrick's hound is an allied enemy entity; Sunniva's sling is the first ranged weapon. | 02 §5, 05 §6 |
| Paths | One of two per character after 3 spent points; replaces the active; 2 Path nodes at cost 2; respec at a campfire for 1 point. Twenty Paths in 02 §5. | 02 §5, 05 §19 |
| Crafting ladder | Items do not spoil; ammo stacks of 40; blocking is hold-to-block in a frontal cone; airborne bosses take only ranged damage (50%). Tier 1 always craftable from Hearth Isle. | 05 §20--21 |
| Structure health | Enemies hit structures only when in their path; mites never; players never. Collapse refunds 50%. 300 structures per island. Walls cannot be placed within 6 tiles of lairs, docks, waystones, caches. | 02 §23, 05 §22 |
| Refuge Hut | Closed door drops ordinary enemy targeting after 5 s; bosses break it in 5 hits; regen 2/s only beside a lit campfire. | 02 §23 |
| Signal Beacon | Pings every member of the world on any island; offers spawn-at-beacon to joiners who have reached that island; burns 1 game hour per 4 logs. | 02 §23 |
| Encounter calendar | Identical in every world; game-clock encounters (23:00 night hunt from day 3, 09:00 kite, 14:00 colossus, 19:00 revenants, 7th-night blood moon) and real-clock ones (high tide every 6 loaded hours; gate watch 1 h). Pool roll from seed and day. | 02 §24, 05 §23 |
| Gems | Four gems, boss-only drops; crystal 100% for +1..+3, ruby 80/60/40 for +4..+6, diamond 20/10/5 for +7..+9; any failure loses the gem and keeps the level; emerald adds +10 points to one attempt; items never break; no level cap by tier. Per level: weapon +4% dmg, armor +1 pt reduction, tool +5% speed, shield +3 pt block, all +5% durability. | 02 §25, 05 §24 |
| Blacksmith | One smithy POI per world on a random island (any), unattackable NPC; enhances, repairs, appraises; rolls use the live world random stream. Per-world roll: base fee log-uniform 1,000 to 1,000,000 gold, bonus 0 to +10 points tied to the fee; attempt fee = base x (level - 3); repair = base / 20; success capped at 95%. | 02 §25, 05 §24 |
| Gold | Account currency; only bosses pay it (purse rolled on spawn, 05 §25), split by damage share with companion damage credited to the owner; spent only at the smith in 2.0; market deferred. | 02 §26, 05 §25 |
| New mechanic kinds | `root` and `push`, harvestable boss nodes, split-and-merge, airborne with landing window, strippable armour, item theft, shared-bar group with revive, node devouring, player mirroring, arena slow with boss haste, lance-splitting pillars. Each is one entry in the boss schema's `mechanics` list, implemented once in `game-core`. | 04 §16, 05 §13 |

## M13 (archipelago, as built)

| Area | Assumption | Where |
| --- | --- | --- |
| Plan order | Middle islands are sorted by rising threat (Greenveil, Murkmire, Frostglass, Cinder); the final island is last whatever its threat, so a 5-island Frostglass-final world has Cinder in the middle. Final is Frostglass or Cinder at 50/50. | `worldgen/plan.ts` |
| Travel | Every island of the plan that is not locked is a known destination from the start; the raft sails to any of them. | `protocol/world-host.ts` |
| Final dock gate | Off (`FINAL_DOCK_GATE_ENABLED = false`) until M14 supplies guardians, so the final island is sailable from the start; with the gate on it needs 2 defeated guardians. Worlds saved while the gate is off stay unlocked. | `game-core`, `protocol/save.ts` |
| Biome | Terrain classes and collision are the same on every island; `IslandTemplate.biome` (temperate, woodland, swamp, frost, volcanic) only selects ground, tree and ambience sets. `mvp` is retired (always true). | `game-data/content/islands.ts` |
| Substitutes | Bog iron and reed substitute through their own recipes (`iron_ingot_bog`, `rope_reed`). | `game-data/content/recipes.ts` |
| Hazard tuning | Pool 2/s ignoring armor, radius 2--4 tiles, 5--8 per island; vent 12 damage, 6 s cycle, 1.2 s telegraph, 0.5 s burst, radius 1--2 tiles, 6--10 per island, phase derived from the world clock and the hazard id; cold 1.5x hunger drain outside structure light. Tonic ward 120 s, stew warmth 240 s; using one refreshes, never stacks; timed statuses are not saved and end on reload. | `game-data/content/hazards.ts`, `game-core/sim/hazard-rules.ts` |
| Warming stew | 3 frost lichen + 1 branch at a campfire. | `game-data/content/recipes.ts` |
| Frostglass | Has no fiber source; the raft travels with the party so nobody is stranded. | `game-data/content/islands.ts` |
| Enemies | No new enemies; a pressure multiplier of 1 / 1.25 / 1.5 / 1.75 / 2 by template scales the number of roaming zones. | `game-data/content/islands.ts` |
| Boss lair | One per island, 5x5 marker with a radius-14 arena kept clear of nodes, POIs and enemy zones; dock distance 40 tiles relaxing through 30, 20, 0 on small islands. Final gate 7x5, final island only, 30 tiles from a dock. Both inert until M14. | `worldgen/placement.ts`, `game-data/content/pois.ts` |
| Legacy worlds | Pre-M13 worlds stay two islands (Hearth, Greenveil), `island_count` 2, and regenerate with the old templates. | `protocol/save.ts`, `worldgen/template-version.ts` |

## M14 (bosses, as built)

| Area | Assumption | Where |
| --- | --- | --- |
| Roster | Pool A only: one guardian per biome (no roll until M19), three roaming bosses, the Ashen Warden. A Frostglass-final world also gets the Ashen Warden until the Glass Sovereign lands in M19. | `game-data/content/bosses.ts` |
| Charred boar | New enemy `charred_boar` with Bramble Boar stats (drops raw meat 1-2), summoned by the Ember Wyrm (phase 3) and the Warden (phase 2). | `game-data/content/enemies.ts` |
| Telegraph floor | Every attack telegraphs for at least 0.8 s, enforced by the schema; Gloam Mother's Bite is 0.8 s, not 0.6 s as in 05 §13. | `game-data/schemas.ts` |
| Arenas | A guardian arena is a circle of 14 tiles around the lair centre with no walls; guardians never leave it. The Warden's arena is a circle of 14 tiles on the Final Gate's interact tile: generation does not clear it, so hazards and enemy zones inside are switched off while the fight is engaged, and up to about 18% of it can be blocked ground. Reset after 15 s with no living player inside. | `game-core/sim/bosses.ts` |
| Numbers 05 left open | Move speeds 70-110, attack sizes, selection ranges, cooldowns 2-20 s, Vanish and Burrow hidden 2 s, slam chain 0.5 s between hits, thorn row 6 damage per second of contact, boss poison 3/s and burn 4/s lingering 1 s after leaving, Wyrm ember vents copy the heat vent (12 damage, 6 s cycle). All marked ASSUMPTION in code. | `game-data/content/bosses.ts`, `game-core/sim/bosses.ts` |
| Drops | First pass: Matriarch raw meat 2-4 plus the tusk always; Stalker herbs 2-3 plus the fang at 50%; Hulk bog iron 2-4, reed 3-5; Rime rime shard 1-2, ice crystal 1-2 at 50%; Wyrm wyrm scale 1-2, ember ore 2-3; Warden heart, unique weapon, ancient shard x3. Echoes drop nothing. Relic only on the first kill per world; ordinary loot on every kill. | `game-data/content/bosses.ts` |
| Inert items | `night_lens` (accessories), `salt_iron` substitution, the vest and frost club recipes (M21), `stalker_fang` attack speed, `tide_cleaver` knockback and `ash_brand` burning hits (no weapon traits yet) exist but do nothing extra. Relics keep category `rare` with a `relic` tag and are never packable. | `game-data/content/items.ts` |
| Afflictions | Slow, poison and burn refresh rather than stack and are not saved, like the M13 statuses. | `game-core/sim/bosses.ts` |
| Roaming | One roaming boss per island, rolled from the seed and stored in the save; first due 2-3 in-game days, then 1.5-3 days after it leaves. It spawns only when due, with a living player on the island and inside its window (Gloam Mother night, Hollow Colossus day, Marauder any); it prefers its habitat and falls back to any walkable point outside 20 tiles of every waystone and campfire. Leaves at dawn or dusk; its arena is 14 tiles around its spawn point. | `game-core/sim/boss-world.ts`, `protocol/boss-roll.ts` |
| Final dock and gate | The final dock gate is on: the final island is hidden until two different guardians have been defeated; M13 worlds saved with the gate off stay unlocked. The gate needs the relics of every non-final island's guardian; the final island's own relic is refused. | `game-core/sim/boss-world.ts` |
| Save | Save schema 5 stores defeated-at and relic flags per guardian, the roaming schedule, delivered relics, gate and Warden flags. Live fights and active roaming bosses are not saved; a v4 world rolls its schedule on load with every guardian alive. Boss timers use clock seconds. | `protocol/save.ts` |
| Island clock | An island first visited mid-session takes the world clock instead of starting at day 0. | `protocol/world-host.ts` |
| Solo | The unlinked solo path has no Final Gate view. | `apps/web` |

Open questions are collected in one place: `docs/open-questions.md`.
