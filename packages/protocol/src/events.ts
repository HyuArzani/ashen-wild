import { z } from 'zod';
import { CheckpointSchema, EntityIdSchema, IslandIdSchema, MapDiscoverySchema, PlayerIdSchema, ResourceNodeStateSchema, StructureStateSchema, WeatherSchema, WorldClockSchema, WorldIdSchema } from '@ashen/game-core';
import { IslandMetadataSchema, WorldSeedSchema } from '@ashen/worldgen';
import { DeathCacheSimSchema, HealingZoneSchema, SimEnemySchema, SimEventSchema, SimPlayerSchema } from './sim-schemas';

export const WorldRefSchema = z.object({
  id: WorldIdSchema,
  seed: WorldSeedSchema,
  generatorVersion: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  catalogueVersion: z.number().int().positive(),
  /** Islands the party may sail to, in order. */
  knownIslandIds: z.array(IslandIdSchema),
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
  /** Checkpoint changed (waystone activated, campfire placed or re-activated). Sent to that player only; drives the "checkpoint set" toast and the map marker. */
  z.object({ type: z.literal('player:checkpoint_set'), playerId: PlayerIdSchema, checkpoint: CheckpointSchema, source: z.enum(['activated', 'placed']) }),
  z.object({ type: z.literal('world:saved'), at: z.number().int().min(0) }),
]);
export type SessionEvent = z.infer<typeof SessionEventSchema>;

/** Discrete, reliable world events. Clients render feedback from these, never from predictions. */
export const WorldEventSchema = z.union([SimEventSchema, SessionEventSchema]);
export type WorldEvent = z.infer<typeof WorldEventSchema>;
export type WorldEventType = WorldEvent['type'];
