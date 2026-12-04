/**
 * Wire protocol version. Bump on any breaking change to message shapes.
 * Client and server must match exactly; the server rejects a mismatched
 * `client:hello` with `PROTOCOL_MISMATCH` (docs/adr/0001-realtime-transport.md).
 */
export const PROTOCOL_VERSION = 8;
// 3: JoinRequest create/code carry `ticket`; userId/displayName/characterId
//    removed (identity comes from the signed ticket, ADR 0005). New server
//    error codes UNAUTHENTICATED and ALREADY_CONNECTED.
// 4: `client:hello` join gains `{ kind: 'world', ticket, worldId }` (ADR 0005,
//    04 §14). The room's character comes from `world_members` (returned by
//    POST /api/worlds/:id/join), not the ticket. New error codes WORLD_NOT_FOUND,
//    NOT_A_MEMBER, BANNED, WORLD_FULL. The `create` (seed/template) and `code`
//    join kinds are removed, with ROOM_NOT_FOUND, ROOM_FULL and INVALID_JOIN_CODE;
//    `welcome.joinCode` is nullable (null for public worlds). 3.x clients cannot join.
// 5: M11 checkpoints. `PlayerState` (so `SimPlayer` in snapshots, deltas and
//    `player:joined`) gains `checkpoint: { islandId, kind: 'spawn' | 'waystone'
//    | 'campfire', entityId | null }`. New command `checkpoint:activate
//    { entityId }`, new reject reasons NOT_A_CHECKPOINT, NOT_YOUR_CAMPFIRE,
//    ALREADY_ACTIVE, new sim event `player:checkpoint_set { playerId,
//    checkpoint, source: 'activated' | 'placed' }`. POI id `waystone` appears in
//    `island.pois`. 4.x clients fail the schema parse on the new field.
// 6: M12 satchel. New commands `satchel:pack { source: { kind: 'inventory' | 'equipment', slot },
//    satchelSlot: 0-3 | null }` and `satchel:unpack { satchelSlot }` (the commandId is the persisted
//    idempotency key). New reject reasons NOT_PACKABLE, UNKNOWN_STACK, SATCHEL_FULL, SATCHEL_SLOT_EMPTY,
//    NOT_AT_CHECKPOINT, TRANSFER_KEY_REUSED, TRANSFER_ABORTED, SATCHEL_UNAVAILABLE. `server:welcome`
//    gains a required `satchel`; new server message `server:satchel { update: { satchel, transfer } }`.
//    New HTTP route GET /api/me -> { user, satchel }. 5.x clients fail the welcome parse.
// 7: M13 archipelago. `server:welcome`'s `world` gains a required `islandPlan: { islandId, templateId }[]` (every island of the
//    world including a locked final one; `knownIslandIds` stays "sailable now"). `IslandMetadata` (so `island` in snapshots) gains
//    `isFinal`, `hazards: { id, hazardId, tile, radiusTiles }[]` and `discoverableCells`. `SimPlayer` gains `poisonWardUntil`,
//    `warmthUntil`, `poisoned`, `chilled`. New sim events `hazard:damaged` and `player:status`, new session event
//    `world:known_islands { knownIslandIds }`, new reject reason DESTINATION_LOCKED. Directory `WorldRow` gains `islandCount`.
//    POI ids `boss_lair` and `final_gate` appear in `island.pois`. 6.x clients fail the welcome parse.
// 8: M14 bosses. Snapshots gain optional `bosses: BossView[]`, `bossZones: BossZoneView[]` and `bossWorld: BossWorldView`; deltas gain
//    optional full lists `bosses` and `bossZones` (bosses.ts). `SimPlayer` gains optional `slowUntil`, `slowFraction`, `poisonUntil`,
//    `poisonPerSecond`, `burnUntil`, `burnPerSecond`. New sim events boss:spawned, boss:engaged, boss:telegraph, boss:damaged,
//    boss:phase, boss:reset, boss:defeated, boss:announced, boss:departed, player:pulled, player:affliction, relic:delivered,
//    gate:opened, world:bosses (world-wide ones listed in sim-schemas.ts). New command `gate:deliver { gateEntityId, hotbarSlot }`
//    with reject reasons NOT_A_RELIC, RELIC_NOT_REQUIRED, RELIC_ALREADY_DELIVERED, GATE_ALREADY_OPEN. Catalogue 3 adds boss items
//    and the `charred_boar` enemy. 7.x clients are refused at hello.
