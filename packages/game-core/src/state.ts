import { z } from 'zod';
import {
  ContentIdSchema,
  EntityIdSchema,
  IslandIdSchema,
  PlayerIdSchema,
  TileCoordSchema,
  UserIdSchema,
  Vec2Schema,
} from './ids';
import { BALANCE } from './constants';

/**
 * Runtime state shapes shared by the authoritative server, the client
 * projection layer and the save format. Pure data; no behaviour.
 */

export const ItemStackSchema = z.object({
  itemId: ContentIdSchema,
  quantity: z.number().int().min(1),
});
export type ItemStack = z.infer<typeof ItemStackSchema>;

/** A stack carrying per-instance tool/weapon state. Durability absent = not a tool. */
export const InventorySlotSchema = z.object({
  itemId: ContentIdSchema,
  quantity: z.number().int().min(1),
  durability: z.number().int().min(0).optional(),
});
export type InventorySlot = z.infer<typeof InventorySlotSchema>;

export const InventorySchema = z.object({
  /** Fixed-length slot array; null = empty slot. */
  slots: z.array(InventorySlotSchema.nullable()).max(BALANCE.inventory.slots),
  /** Indexes into `slots`; null = empty hotbar slot. */
  hotbar: z.array(z.number().int().min(0).nullable()).max(BALANCE.inventory.hotbarSlots),
});
export type Inventory = z.infer<typeof InventorySchema>;

export const EquipmentSlotSchema = z.enum(['main_hand', 'body']);
export type EquipmentSlot = z.infer<typeof EquipmentSlotSchema>;

export const EquipmentSchema = z.object({
  main_hand: InventorySlotSchema.nullable(),
  body: InventorySlotSchema.nullable(),
});
export type Equipment = z.infer<typeof EquipmentSchema>;

export const FacingSchema = z.enum(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']);
export type Facing = z.infer<typeof FacingSchema>;

export const VitalsSchema = z.object({
  health: z.number().min(0).max(BALANCE.health.max),
  hunger: z.number().min(0).max(BALANCE.hunger.max),
  stamina: z.number().min(0).max(BALANCE.stamina.max),
});
export type Vitals = z.infer<typeof VitalsSchema>;

export const PlayerLifeStateSchema = z.enum(['alive', 'dead', 'respawning']);
export type PlayerLifeState = z.infer<typeof PlayerLifeStateSchema>;

/**
 * Where a player returns after death and after being parked (04 §15). One per
 * player per world. `entityId` is the waystone POI id (`<island>:poi:<n>`) or the
 * campfire structure id; null for `spawn` (the island's spawn point).
 */
export const CheckpointKindSchema = z.enum(['spawn', 'waystone', 'campfire']);
export type CheckpointKind = z.infer<typeof CheckpointKindSchema>;
export const CheckpointSchema = z.object({
  islandId: IslandIdSchema,
  kind: CheckpointKindSchema,
  entityId: EntityIdSchema.nullable(),
});
export type Checkpoint = z.infer<typeof CheckpointSchema>;

export const PlayerStateSchema = z.object({
  id: PlayerIdSchema,
  userId: UserIdSchema,
  characterId: ContentIdSchema,
  displayName: z.string().min(1).max(24),
  islandId: IslandIdSchema,
  position: Vec2Schema,
  facing: FacingSchema,
  vitals: VitalsSchema,
  lifeState: PlayerLifeStateSchema,
  inventory: InventorySchema,
  equipment: EquipmentSchema,
  unlockedRecipeIds: z.array(ContentIdSchema),
  unlockedSkillIds: z.array(ContentIdSchema),
  skillPoints: z.number().int().min(0),
  /** Where this player respawns: an active camp structure or the world spawn. */
  respawnPoint: z.object({ islandId: IslandIdSchema, position: Vec2Schema }),
  /** M11: the authoritative return point (`createPlayer` starts it at the island spawn). */
  checkpoint: CheckpointSchema,
  deathCacheIds: z.array(EntityIdSchema),
});
export type PlayerState = z.infer<typeof PlayerStateSchema>;

export const DayPhaseSchema = z.enum(['dawn', 'day', 'dusk', 'night']);
export type DayPhase = z.infer<typeof DayPhaseSchema>;

/** Weather is P1 (01_PRD §7); only `clear` exists in MVP but the field is persisted now. */
export const WeatherSchema = z.enum(['clear']);
export type Weather = z.infer<typeof WeatherSchema>;

export const WorldClockSchema = z.object({
  /** Completed full day cycles. */
  day: z.number().int().min(0),
  /** Seconds elapsed in the current cycle, 0 <= t < day + night length. */
  secondsIntoCycle: z.number().min(0),
});
export type WorldClock = z.infer<typeof WorldClockSchema>;

/** A terrain tile changed from its generated value (e.g. stump, cleared ground). */
export const TileOverrideSchema = z.object({
  tile: TileCoordSchema,
  tileId: ContentIdSchema,
});
export type TileOverride = z.infer<typeof TileOverrideSchema>;

export const ResourceNodeStateSchema = z.object({
  id: EntityIdSchema,
  nodeId: ContentIdSchema,
  tile: TileCoordSchema,
  /** Remaining harvests before depletion. */
  harvestsRemaining: z.number().int().min(0),
  /** World-clock seconds at which the node regrows; null = never. */
  regrowAtWorldSeconds: z.number().min(0).nullable(),
});
export type ResourceNodeState = z.infer<typeof ResourceNodeStateSchema>;

export const RotationSchema = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);
export type Rotation = z.infer<typeof RotationSchema>;

export const StructureStateSchema = z.object({
  id: EntityIdSchema,
  structureId: ContentIdSchema,
  ownerPlayerId: PlayerIdSchema,
  tile: TileCoordSchema,
  rotation: RotationSchema,
  /** Shared container contents; only present for storage structures. */
  storage: z.array(InventorySlotSchema.nullable()).optional(),
});
export type StructureState = z.infer<typeof StructureStateSchema>;

export const DeathCacheStateSchema = z.object({
  id: EntityIdSchema,
  ownerPlayerId: PlayerIdSchema,
  islandId: IslandIdSchema,
  position: Vec2Schema,
  items: z.array(ItemStackSchema),
  expiresAtWorldSeconds: z.number().min(0),
  recovered: z.boolean(),
});
export type DeathCacheState = z.infer<typeof DeathCacheStateSchema>;

export const EnemyAiStateSchema = z.enum([
  'idle',
  'patrol',
  'detect',
  'telegraph',
  'attack',
  'recovery',
  'return',
  'dead',
]);
export type EnemyAiState = z.infer<typeof EnemyAiStateSchema>;

export const EnemyStateSchema = z.object({
  id: EntityIdSchema,
  enemyId: ContentIdSchema,
  position: Vec2Schema,
  facing: FacingSchema,
  health: z.number().min(0),
  ai: EnemyAiStateSchema,
  targetPlayerId: PlayerIdSchema.nullable(),
  leashOrigin: Vec2Schema,
});
export type EnemyState = z.infer<typeof EnemyStateSchema>;

/** Map discovery is per island and independent of chunk streaming. */
export const MapDiscoverySchema = z.object({
  islandId: IslandIdSchema,
  cellSizeTiles: z.number().int().min(1),
  cellsWide: z.number().int().min(1),
  cellsHigh: z.number().int().min(1),
  /** Row-major bitset as base64; 1 = discovered. */
  discoveredBits: z.string(),
  discoveredPoiIds: z.array(EntityIdSchema),
});
export type MapDiscovery = z.infer<typeof MapDiscoverySchema>;
