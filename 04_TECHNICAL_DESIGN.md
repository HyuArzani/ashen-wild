# 04 --- Technical Design

## 1. Goals

-   Browser-first responsive game.
-   Phaser handles rendering, input integration, camera, and client-side
    presentation.
-   Framework-independent TypeScript modules own gameplay rules and
    data.
-   Server-authoritative co-op simulation.
-   Deterministic world generation and versioned persistence.
-   Modular codebase that another AI can implement incrementally.

## 2. Proposed stack

  -----------------------------------------------------------------------
  Layer                               Technology
  ----------------------------------- -----------------------------------
  Web application                     Next.js App Router + TypeScript

  Game client                         Phaser 3

  UI                                  React components outside the Phaser
                                      canvas

  Styling                             CSS modules or Tailwind; choose one
                                      consistently

  Validation                          Zod for API and persisted data
                                      validation

  Realtime                            WebSocket transport (Socket.IO or
                                      ws; choose after prototype)

  Game server                         Node.js TypeScript authoritative
                                      room process

  Database                            PostgreSQL

  Cache/session coordination          Redis only when scale requires it

  Local offline/dev save              IndexedDB

  Testing                             Vitest + Playwright

  Asset format                        SVG masters, PNG/WebP atlases
  -----------------------------------------------------------------------

Avoid adding a separate REST backend framework unless the project needs
it. Next.js can handle account/lobby APIs initially; the realtime
simulation should run in a dedicated Node process.

## 3. High-level architecture

### Client

-   Next.js shell: menu, auth, lobby, settings, world selection.
-   Phaser scene: world rendering, camera, animation, effects.
-   Input adapter: keyboard/mouse or touch controls.
-   UI overlay: inventory, crafting, map, party, status.
-   Client prediction: local movement only initially; server remains
    authoritative for outcomes.
-   State projection: convert server snapshots/events into renderable
    state.

### Server

-   Authentication/session gateway.
-   Room manager: create/join/leave world rooms.
-   Authoritative world simulation: players, enemies, resource nodes,
    combat, hunger, day/night.
-   Command validator: range, cooldown, ownership, recipe, inventory
    capacity.
-   Persistence service: snapshot and mutation log.
-   World generator: same deterministic seed and generator version.

### Shared package

-   Types and schemas.
-   Item/recipe/enemy/character definitions.
-   Pure calculations and deterministic generation utilities.
-   Protocol event definitions.
-   Balance constants.

Suggested monorepo:

``` text
apps/
  web/                 # Next.js + Phaser client
  game-server/         # authoritative realtime server
packages/
  game-core/           # framework-independent rules
  game-data/           # JSON/TS content definitions
  protocol/            # message schemas and event types
  worldgen/            # deterministic island generation
  ui/                  # optional shared UI primitives
```

## 4. Multiplayer model

**Server authoritative.** Clients send intents/commands; they do not
decide final inventory, damage, crafting, enemy health, or world
mutations.

Example commands: - `player:move` - `player:interact` -
`player:attack` - `player:dodge` - `player:use_ability` -
`inventory:move_item` - `craft:request` - `structure:place` -
`island:travel`

Server validates every command. Never trust client-provided damage, item
count, resource yield, cooldown completion, or target distance.

### Simulation

-   Start with server tick 20 Hz for movement/combat; profile before
    increasing.
-   Send snapshots or delta updates at a lower configurable rate
    (e.g. 10--15 Hz).
-   Use interpolation for remote players and enemies.
-   Local player movement can be predicted; reconcile to authoritative
    position.
-   Use entity IDs stable within a world.
-   Use sequence numbers for client commands and acknowledgements.
-   Use idempotency keys for inventory/crafting mutations.
-   Clamp movement speed and validate collision server-side.

### Room lifecycle

-   Host creates world; server creates room and seed.
-   Invite code maps to room ID, not raw database identifiers.
-   Joining client receives world metadata and nearby entity snapshot.
-   Room continues while at least one player remains, according to
    session policy.
-   Disconnect grace period allows reconnect.
-   On empty room, save and unload after a configurable delay.

### Island transitions

For MVP, travel is a server-approved transition: 1. Party activates
boat/dock. 2. Server verifies party state and destination. 3. Server
saves current island snapshot. 4. Server loads/generates destination
island. 5. Clients receive transition event and new island snapshot. 6.
Party spawns at valid destination dock.

## 5. World generation

Use deterministic PRNG with independent streams: - `worldSeed` -
`islandSeed = hash(worldSeed, islandId)` -
`terrainSeed = hash(islandSeed, "terrain")` -
`poiSeed = hash(islandSeed, "poi")` -
`resourceSeed = hash(islandSeed, "resources")` -
`enemySeed = hash(islandSeed, "enemies")`

This prevents a change to POI placement from unexpectedly changing
terrain or resources.

### Island representation

-   Bounded island coordinate space.
-   Chunk grid, e.g. 32×32 tiles per chunk (tune based on render scale).
-   Each chunk stores terrain tile IDs and static object placements.
-   Dynamic entities tracked separately.
-   Island metadata stores biome, bounds, docks, POIs, spawn zones.
-   Chunk streaming based on player proximity.
-   Map discovery stored separately from active chunk state.

### Generation pipeline

1.  Select island archetypes and topology from seed.
2.  Generate island mask/shoreline.
3.  Generate terrain and biome patches.
4.  Place docks and safe spawn.
5.  Place POIs using valid slots and spacing rules.
6.  Distribute resources by biome and distance.
7.  Place enemy zones outside safe radius.
8.  Validate progression resource reachability.
9.  Save generator version and generated metadata.

Use authored templates for POIs and procedural placement for variety. Do
not attempt fully freeform structure generation for MVP.

## 6. Persistence and save model

PostgreSQL is source of truth for online worlds. IndexedDB is only for
local preferences/cache and optional offline prototype saves.

Suggested entities: - `users` - `worlds` - `world_members` - `islands` -
`world_snapshots` - `world_events` (optional append-only mutation log) -
`player_profiles` - `player_world_state` - `invite_codes`

World save fields: - world ID, seed, generator version, schema
version. - world clock and weather. - island metadata and modified chunk
state. - harvested/depleted resource nodes. - built structures and
storage contents. - opened POIs/containers and loot claims. - discovered
map cells. - party respawn/camp state.

Player save fields: - user/player ID, selected character. -
position/island. - health/hunger/stamina. -
inventory/equipment/hotbar. - unlocked recipes and skills. - last safe
respawn point. - death cache references.

Use versioned JSONB snapshots initially. Add normalized tables only
where querying or concurrency requires them. Save mutations
transactionally. Snapshot periodically and after important events.

## 7. Core data contracts

All network messages must be validated with schemas. Example conceptual
types:

``` ts
type WorldId = string;
type EntityId = string;
type IslandId = string;

interface WorldRef {
  id: WorldId;
  seed: number;
  generatorVersion: number;
  schemaVersion: number;
}

interface PlayerCommand {
  commandId: string;
  sequence: number;
  type: string;
  payload: unknown;
}

interface PlayerState {
  id: EntityId;
  characterId: string;
  islandId: IslandId;
  x: number;
  y: number;
  health: number;
  hunger: number;
  stamina: number;
}

interface ItemStack {
  itemId: string;
  quantity: number;
}
```

Do not use `unknown` at runtime without schema parsing. These are
illustrative interfaces; actual protocol schemas must be explicit and
versioned.

## 8. Client rendering and responsive design

-   Phaser canvas scales to available viewport while preserving world
    aspect ratio.
-   React HUD adapts to viewport and safe areas.
-   Desktop: WASD, mouse aim/attack, E interact, Space dodge, number
    keys hotbar.
-   Mobile: virtual joystick, attack button, dodge button, ability
    button, contextual interact button.
-   Avoid putting all actions on screen at once; show contextual
    controls.
-   Landscape is preferred for gameplay; portrait should show a clear
    rotate-device prompt or a simplified supported layout. Product
    requirement is responsive, so choose and test an explicit portrait
    policy before release.
-   Inventory/map/crafting should be modal panels with touch-friendly
    targets.

## 9. Performance

-   Chunk activation around players; unload distant visual objects.
-   Pool particles and frequently spawned entities.
-   Atlas-pack sprites and UI icons.
-   Limit active AI and collision bodies.
-   Avoid React re-rendering every simulation frame.
-   Keep Phaser state in game runtime; React subscribes to coarse UI
    state.
-   Profile on representative low/mid-range Android devices and older
    laptops.
-   Use visibility culling and reduced effects on low-power devices.

## 10. Security and reliability

-   Validate all client commands.
-   Rate-limit actions and lobby creation.
-   Do not expose database credentials in browser bundles.
-   Use secure session cookies or short-lived tokens.
-   Sanitize display names and chat if chat is later added.
-   Protect invite codes from brute-force guessing.
-   Validate ownership of world/player records.
-   Use idempotent item/craft operations.
-   Handle duplicate, late, and out-of-order commands.
-   Log server errors and important economy mutations.
-   Do not persist client-reported authoritative state.

## 11. Testing strategy

-   Unit: recipes, inventory capacity, damage, cooldowns, hunger,
    respawn penalties.
-   Property tests: deterministic generation and valid placement
    constraints.
-   Integration: two clients join, move, gather, craft, fight, travel,
    disconnect/reconnect.
-   E2E: new world → gather → craft campfire → survive night → travel →
    die → respawn → reconnect.
-   Performance: entity/chunk stress tests and mobile browser profiling.
-   Visual: screenshot comparisons for UI breakpoints and art scale.

## 12. Technical decisions to revisit

-   Socket.IO vs raw WebSocket after a two-client latency prototype.
-   Dedicated authoritative server hosting and region selection.
-   Account provider and guest-account upgrade.
-   Snapshot frequency and event log strategy.
-   Whether portrait gameplay is fully supported or rotate-to-landscape.
-   Anti-cheat and moderation requirements if public matchmaking is
    introduced.
