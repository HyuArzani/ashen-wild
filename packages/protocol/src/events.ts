import { z } from 'zod';
import { EntityIdSchema, IslandIdSchema, MapDiscoverySchema, PlayerIdSchema, ResourceNodeStateSchema, StructureStateSchema, WeatherSchema, WorldClockSchema, WorldIdSchema } from '@ashen/game-core';
import { IslandMetadataSchema, IslandPlanSchema, WorldSeedSchema } from '@ashen/worldgen';
import { DeathCacheSimSchema, HealingZoneSchema, SimEnemySchema, SimEventSchema, SimPlayerSchema } from './sim-schemas';
import { BossViewSchema, BossWorldViewSchema, BossZoneViewSchema } from './bosses';

export const WorldRefSchema = z.object({
  id: WorldIdSchema,
  seed: WorldSeedSchema,
  generatorVersion: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  catalogueVersion: z.number().int().positive(),
  /** Islands the party may sail to now, in order. The locked final island is absent until it is unlocked. */
  knownIslandIds: z.array(IslandIdSchema),
  /** M13 (protocol 7): every island of the world with its template, in order; the last entry is the final island (2 entries only for legacy worlds). */
  islandPlan: IslandPlanSchema,
});
export type WorldRef = z.infer<typeof WorldRefSchema>;

/** Full authoritative view of the island a client is on. Sent on join, reconnect and island transition. */
export const IslandSnapshotSchema = z.object({
  tick: z.number().int().min(0),
  island: IslandMetadataSchema,
  worldSeconds: z.number().min(0),
  clock: WorldClockSchema,
  weather: WeatherSchema,
  players: z.array(SimPlayerSchema),
  enemies: z.array(SimEnemySchema),
  resourceNodes: z.array(ResourceNodeStateSchema),
  structures: z.array(StructureStateSchema),
  deathCaches: z.array(DeathCacheSimSchema),
  healingZones: z.array(HealingZoneSchema),
  discovery: MapDiscoverySchema,
  /** M14 (protocol 8): every boss on this island (the server always sends it; optional so older fixtures parse). */
  bosses: z.array(BossViewSchema).optional(),
  /** M14: lingering boss zones on this island. */
  bossZones: z.array(BossZoneViewSchema).optional(),
  /** M14: world-wide boss state (guardians per island, roaming markers, Final Gate, Warden flag). Later changes arrive as `world:bosses`. */
  bossWorld: BossWorldViewSchema.optional(),
});
export type IslandSnapshot = z.infer<typeof IslandSnapshotSchema>;

/** Frequent (10 Hz) partial update, addressed to one client: `self` is that client's full player. */
export const DeltaSnapshotSchema = z.object({
  tick: z.number().int().min(0),
  worldSeconds: z.number().min(0),
  clock: WorldClockSchema,
  self: SimPlayerSchema,
  players: z.array(SimPlayerSchema.pick({ id: true, position: true, facing: true, vitals: true, lifeState: true, gather: true })),
  enemies: z.array(SimEnemySchema.pick({ id: true, position: true, facing: true, health: true, ai: true, attack: true, attackDir: true, stateUntil: true })),
  removedEntityIds: z.array(EntityIdSchema),
  /** M14 (protocol 8): the FULL list of bosses on the island each delta (a boss absent from it is gone). Always sent; optional for fixtures. */
  bosses: z.array(BossViewSchema).optional(),
  /** M14: the FULL list of lingering boss zones each delta. */
  bossZones: z.array(BossZoneViewSchema).optional(),
});
export type DeltaSnapshot = z.infer<typeof DeltaSnapshotSchema>;

/** Session-level events the simulation does not know about. */
export const SessionEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('player:joined'), player: SimPlayerSchema }),
  z.object({ type: z.literal('player:left'), playerId: PlayerIdSchema, reason: z.enum(['quit', 'timeout']) }),
  z.object({ type: z.literal('player:disconnected'), playerId: PlayerIdSchema, graceSeconds: z.number().min(0) }),
  z.object({ type: z.literal('player:reconnected'), playerId: PlayerIdSchema }),
  z.object({ type: z.literal('map:discovered'), discovery: MapDiscoverySchema }),
  z.object({ type: z.literal('island:snapshot'), snapshot: IslandSnapshotSchema }),
  z.object({ type: z.literal('world:saved'), at: z.number().int().min(0) }),
  /** M13: the sailable island list changed (the final dock unlocked). World-wide: sent to every connection regardless of island. */
  z.object({ type: z.literal('world:known_islands'), knownIslandIds: z.array(IslandIdSchema) }),
]);
export type SessionEvent = z.infer<typeof SessionEventSchema>;

/** Discrete, reliable world events. Clients render feedback from these, never from predictions. */
export const WorldEventSchema = z.union([SimEventSchema, SessionEventSchema]);
export type WorldEvent = z.infer<typeof WorldEventSchema>;
export type WorldEventType = WorldEvent['type'];
