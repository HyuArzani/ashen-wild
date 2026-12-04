# 04 --- Technical Design

**Version:** 2.0 (direction update 2026-11-30). Sections 1--12 are the
implemented baseline with inline amendments; sections 13--17 cover
accounts, the world directory, checkpoints and the satchel, bosses and
objectives, and the wiki.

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

-   A world is created through the directory API (§14) and stored
    before any room exists; the room is loaded on the first join.
-   Rooms are keyed by **world id**. The 6-character code is a lookup
    alias for private worlds only; public worlds are joined by id from
    the list. (1.0 keyed rooms by template and seed; that is replaced.)
-   Joining client presents a session token (§13); the server resolves
    the account, checks membership and the player cap, then sends world
    metadata and the island snapshot around the player's checkpoint.
-   Room continues while at least one player remains.
-   Disconnect grace period allows reconnect; after it, the player is
    parked at their checkpoint and the slot is freed.
-   On empty room, save and unload after a configurable delay. Roaming
    boss timers and the world clock do not advance while unloaded.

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

As built (M13, generator version 3): the island plan is rolled by
`rollIslandPlan(worldSeed)` from its own world-level stream
(`archipelago`), so it never disturbs an island's streams. Per-island
streams are `terrain`, `poi`, `resources`, `enemies` and `hazard`;
waystones keep their own derived stream. Island ids are positional
(`island_0` .. `island_4`). The plan is stored in the save
(`islandPlan`, save schema 4) and its length in `worlds.island_count`.
An island saved by an older generator regenerates with that version's
templates and rules (no lair, no hazards), pinned by golden
fingerprints in `worldgen/legacy-generation.test.ts`; worlds saved
before M13 keep the two-island plan Hearth, Greenveil. Island metadata
gains `isFinal`, `hazards` and `discoverableCells` (4x4-tile discovery
cells containing land). The final island is held out of
`knownIslandIds` while locked (`FINAL_DOCK_GATE_ENABLED`, off until
M14); unlocking broadcasts `world:known_islands`.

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

Entities (2.0): - `users`: id, email (nullable for guests), password
hash, is_guest, display_name, character_id, gold, created_at,
upgraded_at. - `gold_ledger`: id, user_id, world_id, kind (boss_purse /
smith_fee / smith_repair), amount, idempotency key, created_at. -
`sessions`: id, user_id, token hash, expires_at, created_at. -
`worlds`: id, name, owner_user_id, seed, max_players, visibility, code
(private only), status (open / aftermath), island_count, smith_base_fee,
smith_bonus, generator_version, schema_version, created_at, updated_at,
aftermath_ends_at. Destroyed worlds are deleted, not flagged; a
`world_tombstones` row (id, name, ended_at, reason) keeps the directory
honest about a vanished link.
- `world_members`: world_id, user_id, character_id, joined_at,
last_played_at, checkpoint (island id, entity id or spawn), banned_at. -
`world_saves`: world_id, data JSONB (the WorldSave, as today). -
`world_objectives`: world_id, objective id, progress, completed_at
(denormalised from the save for the directory list). - `satchels`:
user_id, slot (0--3), stack (the whole inventory stack as JSON, so
durability and later gem state survive), updated_at. -
`satchel_transfers`: idempotency key, user_id, world_id, direction,
satchel slot, stack, state (prepared / committed / aborted),
created_at, resolved_at (write-ahead record and replay protection). - `world_events`
(optional append-only mutation log).

The directory list reads only `worlds`, `world_members` counts and
`world_objectives`; it never parses the save JSON.

World save fields: - world ID, seed, generator version, schema
version. - world clock and weather. - island plan (template per island)
and per-island metadata and modified chunk state. - harvested/depleted
resource nodes. - built structures and storage contents. - opened
POIs/containers and loot claims. - discovered map cells (world-shared).
- boss state per island: guardian alive / defeated-at / relic claimed;
roaming schedule and active roaming boss. - relics delivered to the
Final Gate; gate open flag. - objective progress and world status.

Player save fields: - user/player ID, selected character. -
position/island. - health/hunger/stamina. -
inventory/equipment/hotbar. - unlocked recipes and skills. -
checkpoint (island id + waystone/campfire entity id, or `spawn`). -
death cache references. - relics held (bound items).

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


## 13. Accounts and sessions

Replaces ADR 0002 (client-minted anonymous `userId`). See ADR 0005.

-   **Auth service** lives in the Next.js app as route handlers under
    `/api/auth/*` (register, login, guest, upgrade, logout, me). It
    owns the `users` and `sessions` tables. Passwords are hashed with
    argon2id; emails are unique, case-insensitive.
-   **Session** is an opaque random token in an httpOnly, SameSite=Lax
    cookie, stored hashed in `sessions`, 30-day sliding expiry. Guest
    sessions use the same table with `is_guest = true` on the user.
-   **Game server hand-off:** the client asks `/api/auth/ticket` for a
    short-lived (60 s) signed ticket (HMAC with a shared secret from
    env) carrying `userId`, `displayName`, `characterId`, `isGuest`. The
    WebSocket `client:hello` sends the ticket instead of a raw userId.
    The game server verifies the signature and expiry and never trusts
    client-sent identity again.
-   **Reconnect token** flow stays as in ADR 0002, but the token is
    bound to the account as well as the slot.
-   **Guest upgrade:** sets email and password on the same `users` row;
    no id change, so memberships, satchel and saves are untouched.
-   Rate limits: 5 failed logins per account per 15 min, 20 guest
    creations per address per hour, 10 world creations per account per
    day.
-   Why not a hosted auth provider: the stack already runs on plain
    Postgres in Docker; a provider would make local Compose depend on
    the internet. Revisit if OAuth is wanted (P1).

## 14. World directory service

HTTP API in the Next.js app, backed by the same Postgres the game server
uses. Without `DATABASE_URL` the JSON file store carries the full
directory too (as built in M10): the web app writes `worlds.json` and
`members.json`, the game server writes `saves/` and `presence/`, both in
one shared `ASHEN_DATA_DIR`, one writer per file.

-   `GET /api/worlds?tab=all|mine&cursor=` returns rows: id, name,
    owner display name, maxPlayers, online, members, status, objectives
    summary, createdAt; `mine` adds checkpoint island and lastPlayedAt.
    Online counts come from the game server through a small internal
    endpoint (`/rooms`) or a `room_presence` table it updates every
    10 s; choose the table to avoid cross-service calls on every list.
-   `POST /api/worlds` creates (403 for guests): validates name (1--40
    chars, filtered), maxPlayers 1--4, visibility, optional seed; rolls
    the archipelago plan (§5 and 02 §19) and the smith price and bonus,
    and writes `worlds` plus the owner's membership (as built in M10:
    only the seed is stored; the room generates the initial save from it
    on first load, so the room stays the only save writer; the plan and
    smith rolls arrive with M13 and M24). Limit: 10 creations per
    account per day. There is no delete
    endpoint; worlds end through the Aftermath (§16).
-   `POST /api/worlds/:id/join` checks ban, visibility (private needs
    the code), membership or free slot, and records membership. The
    client then opens the WebSocket with its ticket and the world id.
    The first join fixes the character for that world; the owner joins
    as their profile character at creation.
-   `POST /api/worlds/lookup { code }` resolves a private world's
    6-character code to its row (404 otherwise; 20 per user per
    10 minutes); the client then joins by id with the same code.
-   `PATCH /api/worlds/:id` owner edits (P1). `POST .../kick`, `.../ban`.
-   The cap counts concurrent online seats, not members. The HTTP
    check is advisory (member or free slot); the game server enforces
    the cap again at hello time (members can race for the last slot;
    refusals are `WORLD_FULL`, `NOT_A_MEMBER`, `BANNED`,
    `WORLD_NOT_FOUND`) and is the only writer of the save. A presence
    row older than 30 s counts as nobody online.
-   Tables as built carry the `ashen_` prefix (`ashen_worlds`,
    `ashen_world_members`, `ashen_world_saves`, `ashen_world_objectives`,
    `ashen_room_presence`; migration `003_directory.sql`, which drops
    the 1.0 save table).
-   `RoomManager.create(seed, template)` becomes `load(worldId)`.

## 15. Checkpoints, parking and the satchel

-   Checkpoint is a field on the player's world state:
    `{ islandId, kind: 'spawn' | 'waystone' | 'campfire', entityId }`.
    Commands: `checkpoint:activate` (range-checked against a waystone
    POI entity or a campfire the player owns). Death and join both
    resolve the spawn position from it; a missing entity (campfire
    destroyed in a future feature) falls back to the island spawn.
-   As built in M11: a waystone is an ordinary POI (`poiId: 'waystone'`)
    and its POI id is the `entityId`; activation is the explicit
    command only, range 48 units; placing a campfire always sets the
    owner's checkpoint (`player:checkpoint_set`, `source: 'placed'`).
    `respawnPoint` is derived from the checkpoint and the 1.0
    `activeCamp` save field is legacy and unused. The checkpoint's
    island decides where the player stands: respawn moves only that
    player (an `island:transition` for one player), a new member starts
    on the first island's shore, and party travel no longer moves
    anyone's respawn point. The room saves when a checkpoint is set.
-   **Seats (M11).** "Online" means connected. `client:leave` parks at
    once and the socket closes only after the parked state is saved; a
    dropped socket saves at once and keeps seat and position for the
    90 s grace, but a hello that needs a seat parks the
    longest-disconnected grace seat and takes it. Messages from a
    replaced connection are ignored. The server refuses room loads
    while shutting down. Each save and load writes one JSON log line
    (`save:queued`, `save:written`, `room:load`).
-   **Parking** generalises the 1.0 parked slot: on leave, the server
    removes the SimPlayer, saves it with its checkpoint, and frees the
    slot. Rejoin restores it at the checkpoint, not at the saved
    position.
-   **Satchel transfers** (as built in M12) are driven by the room and
    stored by the account stores; the game server is the only writer
    and `GET /api/me` only reads. One write-ahead protocol serves both
    stores, because the JSON file store has no cross-file transaction
    (full text: `packages/accounts/src/satchel-store.ts`):
    1.  The client sends `satchel:pack` (an inventory or equipment
        slot) or `satchel:unpack` (a satchel slot); `commandId` is the
        idempotency key. It names slots only, never items or counts.
    2.  The room validates (packable per 05 §18; unpack needs a living
        player within 48 units of any waystone, an owned campfire or
        the island spawn, and room for the whole stack).
    3.  `beginTransfer` writes a `prepared` row holding the whole
        stack. One prepared row per account serialises transfers
        across rooms (`BUSY`).
    4.  The room moves the stack in the sim and appends the key to the
        player's `transferKeys` in the same step, then awaits a world
        save. That save is the commit point.
    5.  `commitTransfer` updates the satchel slot and marks the row
        committed; the client gets `server:satchel`, then the ack.
    Recovery (server start before listening, room load, and before a
    begin that finds an orphaned row): a prepared transfer whose key is
    in the saved player's `transferKeys` is rolled forward; one whose
    world has no save or lacks the key is aborted. A replayed key
    returns the stored result (`replayed: true`); the same key for a
    different transfer is `TRANSFER_KEY_REUSED`. `client:leave` is
    chained after an in-flight transfer. Known limits: a world save
    that keeps failing blocks that account's transfers until restart;
    restoring a world from an older backup is outside the protocol; two
    game-server processes on one data directory are unsupported; replay
    history is 200 transfers per account on files. World destruction
    (M15) must resolve pending transfers before deleting a save.
-   Satchel is also readable through `GET /api/me` for the directory.

## 16. Bosses, roaming events and objectives

-   **Boss definition schema** extends `EnemyDefinition`: `kind`
    (guardian / roaming / final), `biomes`, `phases[]` each with health
    threshold, attack ids, summons and a stagger duration; `attacks[]`
    with shape (line / cone / ring / zone / pull), range, telegraph,
    active, recovery, damage and optional status (slow, poison, burn).
    Arena: radius and reset timeout. Drops: ordinary table plus
    `relicItemId` for guardians and `uniqueWeaponPool` for the final
    boss.
-   **Boss AI** is a second state machine in `game-core/enemy-ai`
    driven by the same tick: Idle → Engage → (select attack by range
    and cooldown) → Telegraph → Active → Recovery → repeat; phase check
    after each damage event; Reset when the arena is empty for the
    timeout. Summons spawn through the existing enemy spawn path.
-   **Roaming director** runs in `stepWorld`: per island a schedule
    rolled at world creation; when due and at least one player is on
    that island, spawn the roaming boss at a rolled zone, emit
    `boss:announced` to every room member, despawn at dawn or on death.
-   **Objectives** are computed, not stored as truth: `objectives.ts`
    derives progress from world state (guardian defeated flags, relics
    delivered, discovery bitsets vs. discoverable cell totals per
    island) and emits `objective:progress` and `world:completed` events.
    The room denormalises them into `world_objectives` on save.
-   **Aftermath and destruction.** On `world:completed` the room sets
    `status = aftermath`, `aftermath_ends_at = now + 600 s`, refuses new
    joins, and broadcasts the countdown. The final boss's drops are
    scattered as separate ground-item entities across the arena, each
    with `claimableBy = damageByPlayer.keys()`; a pickup command from
    anyone else is rejected with `NOT_ELIGIBLE`, and the first accepted
    pickup wins. At zero it: (1) sends `world:ended` and closes every
    connection with a reason the client turns into the directory
    redirect; (2) deletes the save, memberships, objectives, presence
    and the `worlds` row in one transaction and writes the tombstone.
    Parked (offline) members get nothing packed; their satchel and gold
    are untouched. A server restart during an Aftermath resumes the timer
    from `aftermath_ends_at`.
-   **Gold purse split.** The boss entity keeps `purse` (rolled on
    spawn) and a `damageByPlayer` map updated on every hit (companion
    damage credited to the owner). On death, shares are floored and the
    remainder goes to the top damager; the room writes one
    `gold_ledger` row per recipient with the boss entity id as the
    idempotency key, so a replayed death event cannot pay twice.
-   **Shared discovery**: clients send `map:reveal` with cell ranges;
    the server accepts cells within the player's vision radius along
    its recent position samples, merges into the world bitset, and
    broadcasts deltas. Discoverable cell totals are part of generated
    island metadata so 100% is well-defined.
-   As built (M14): boss rules live in `game-core/sim/bosses.ts`
    (island fights) and `game-core/sim/boss-world.ts` (roaming director,
    guardians, Final Gate), with the seeded roll in
    `protocol/boss-roll.ts`. The server resolves telegraph geometry when
    the telegraph starts and sends it in `BossView.attack`, so clients
    draw without re-deriving rules; deltas carry full boss and zone
    lists. World-wide events: `boss:announced`, `boss:departed`,
    `boss:defeated`, `relic:delivered`, `gate:opened`, `world:bosses`.
    Command `gate:deliver`. Protocol 8, save schema 5, catalogue 3.
-   Scaling: boss max health × 1.6 when 4 players are in the arena at
    engage time (not re-evaluated mid-fight).

## 17. Wiki generation

-   `apps/web/src/app/wiki/*` are statically generated routes built
    from `@ashen/game-data` at build time (one page per entry, one
    index per section). Lore text, tips and image references live in
    `packages/game-data/src/content/lore/*.ts` keyed by catalogue id,
    validated at test time so every entry has lore and every lore key
    exists.
-   Cross-links are computed: recipes by ingredient, drops by enemy,
    sources by node tag, bosses by island.
-   Numbers are rendered from the same definitions the sim uses; a test
    asserts the wiki cannot import from `apps/*` and that every
    catalogue id has a page.
-   Search (P1) is a client-side index over names and tags.
## 18. Structures with health, projectiles, companions, scheduler (2.0)

-   **Structure health** is a field on `StructureState`; enemy AI gains
    a "blocked by structure" step: when a path to the target is blocked
    by a structure with health, the enemy targets the structure (boars
    and bosses only). Collapse emits `structure:collapsed` and leaves a
    debris entity. Hut door and gate are structure sub-states that the
    collision layer reads (closed = blocked for enemies and
    non-members).
-   **Refuge rule**: `loseTargetInsideClosedHut` runs in the enemy
    Detect state: a target inside a closed hut for 5 s is dropped and
    cannot be re-acquired while inside.
-   **Projectiles** (sling, bow, throwables, Snare) are sim entities
    with a 0.3 s flight and server hit tests on arrival; the client
    draws them from `projectile:fired` events. Airborne bosses accept
    only projectile damage while airborne.
-   **Companions** (Garrick's hound) are enemies with `faction: ally`,
    reuse the enemy AI with target selection inverted, expire by timer,
    and never hold items.
-   **Encounter scheduler** lives in `stepWorld` beside the roaming
    director: game-clock entries compare `(day, hour)` to the calendar;
    real-clock entries accumulate loaded seconds in the save
    (`loadedSecondsSinceHighTide`). Firing picks the island by player
    count, rolls the pool with `hash(seed, encounterId, day)`, emits
    `encounter:announced` (with ETA) then `encounter:started`, and
    writes `world_next_encounter` for the directory.
-   **Beacon spawn**: the join flow (M11) reads burning beacons on
    islands the member has reached and offers them as spawn choices.
-   **Paths**: `skill:choose_path` validates spent points; the active
    ability resolver reads the chosen Path's `replacesActive` instead of
    the character's base active.

## 19. Enhancement and the blacksmith (2.0)

-   `ItemStack.enhance` (optional, 0--9) is the first per-instance item
    property. Inventory merge, split, storage, death cache, satchel and
    save schemas all carry it; `SAVE_SCHEMA_VERSION` bumps with a
    migration that defaults it to 0. Stacks never merge across different
    levels.
-   Damage, reduction, harvest speed, block and max durability
    calculations in `game-core` read the level through one
    `enhancedStats(item, level)` helper so no rule hard-codes a
    multiplier.
-   The smithy is a POI entity with an NPC sprite; `smith:enhance` and
    `smith:repair` are world commands validated for range, item kind,
    gem band, gold balance and idempotency key, charged through the
    account service's gold transaction (debit ledger row and sim
    mutation in one Postgres transaction, like the satchel), rolled
    with `ctx.random` (world live stream, never seed-derived) using
    `base + smithBonus + emeraldBonus` capped at 95%, and ledgered so a
    retry returns the same result without a second charge.
-   Placement: worldgen picks the island with
    `hash(worldSeed, "smithy")` among all islands, then a slot with the
    POI spacing rules; stored in island metadata so the map marker and
    the wiki's "where is the smith" line read the same data. The
    smith's `baseFee` and `bonus` are rolled at creation (05 §24) and
    stored on `worlds` for the directory.
-   Client: Smithy panel (item picker, gem picker, emerald toggle, odds
    and gold fee preview, balance, result animation), "+n" badge and
    glow tiers on item icons, appraisal tooltip, gold counter on the
    HUD and directory header.

