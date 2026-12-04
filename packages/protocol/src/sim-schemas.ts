import { z } from 'zod';
import {
  CheckpointSchema,
  DayPhaseSchema,
  EnemyStateSchema,
  EntityIdSchema,
  FacingSchema,
  ItemStackSchema,
  PlayerIdSchema,
  PlayerStateSchema,
  ResourceNodeStateSchema,
  StructureStateSchema,
  Vec2Schema,
  WeatherSchema,
  WorldClockSchema,
  type DeathCacheSim,
  type HealingZone,
  type SimEnemy,
  type SimEvent,
  type SimPlayer,
} from '@ashen/game-core';

/**
 * Zod mirrors of the simulation types so snapshots and events can cross
 * the wire validated. `satisfies` keeps them in lock-step with game-core.
 */

export const GatherProgressSchema = z.object({ nodeEntityId: EntityIdSchema, commandId: z.string().min(1), startedAt: z.number(), endsAt: z.number() });

export const SimPlayerSchema = PlayerStateSchema.extend({
  milestoneIds: z.array(z.string()),
  discoveredItemIds: z.array(z.string()),
  discoveredPoiIds: z.array(z.string()),
  attackReadyAt: z.number(),
  dodgeUntil: z.number(),
  invulnerableUntil: z.number(),
  abilityReadyAt: z.number(),
  quickHarvestUntil: z.number(),
  gather: GatherProgressSchema.nullable(),
  respawnAt: z.number().nullable(),
  starvingSeconds: z.number(),
  lastDamagedAt: z.number(),
  /** M13 (protocol 7). The server always sends them; typed optional (absent = 0 / false) so client fixtures need no edit. */
  poisonWardUntil: z.number().optional(),
  warmthUntil: z.number().optional(),
  poisoned: z.boolean().optional(),
  chilled: z.boolean().optional(),
}) satisfies z.ZodType<SimPlayer>;

export const EnemyAttackKindSchema = z.enum(['charge', 'lunge', 'slam', 'sweep']);

export const SimEnemySchema = EnemyStateSchema.extend({
  zoneId: z.string(),
  stateUntil: z.number(),
  attackReadyAt: z.number(),
  attack: EnemyAttackKindSchema.nullable(),
  attackDir: Vec2Schema,
  attackLanded: z.boolean(),
  attackOrigin: Vec2Schema,
  respawnAt: z.number().nullable(),
  lastHitAt: z.number(),
  patrolTarget: Vec2Schema.nullable(),
}) satisfies z.ZodType<SimEnemy>;

export const DeathCacheSimSchema = z.object({
  id: EntityIdSchema,
  ownerPlayerId: PlayerIdSchema,
  position: Vec2Schema,
  items: z.array(ItemStackSchema),
  expiresAt: z.number(),
  recovered: z.boolean(),
}) satisfies z.ZodType<DeathCacheSim>;

export const HealingZoneSchema = z.object({
  id: z.string(),
  ownerPlayerId: PlayerIdSchema,
  center: Vec2Schema,
  radiusUnits: z.number(),
  healthPerSecond: z.number(),
  until: z.number(),
}) satisfies z.ZodType<HealingZone>;

const pid = PlayerIdSchema;
const eid = EntityIdSchema;

/** Discrete simulation events as emitted by game-core; the server relays them verbatim. */
export const SimEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('player:damaged'), playerId: pid, amount: z.number(), sourceEntityId: eid.nullable() }),
  z.object({ type: z.literal('player:healed'), playerId: pid, amount: z.number() }),
  z.object({ type: z.literal('player:ate'), playerId: pid, itemId: z.string() }),
  z.object({ type: z.literal('player:died'), playerId: pid, cacheId: eid.nullable() }),
  z.object({ type: z.literal('player:respawned'), playerId: pid, position: Vec2Schema }),
  z.object({ type: z.literal('player:dodged'), playerId: pid }),
  z.object({ type: z.literal('player:attacked'), playerId: pid, facing: FacingSchema, hitEntityIds: z.array(eid) }),
  z.object({ type: z.literal('player:ability'), playerId: pid, kind: z.string() }),
  z.object({ type: z.literal('player:milestone'), playerId: pid, milestoneId: z.string(), skillPoints: z.number() }),
  z.object({ type: z.literal('player:recipe_unlocked'), playerId: pid, recipeId: z.string() }),
  z.object({ type: z.literal('player:starving'), playerId: pid }),
  z.object({ type: z.literal('node:harvested'), playerId: pid, nodeEntityId: eid, granted: z.array(ItemStackSchema), depleted: z.boolean(), node: ResourceNodeStateSchema }),
  z.object({ type: z.literal('node:regrown'), nodeEntityId: eid, node: ResourceNodeStateSchema }),
  z.object({ type: z.literal('tool:broke'), playerId: pid, itemId: z.string() }),
  z.object({ type: z.literal('craft:completed'), playerId: pid, recipeId: z.string(), output: ItemStackSchema }),
  z.object({ type: z.literal('structure:placed'), playerId: pid, structureEntityId: eid, structureId: z.string(), structure: StructureStateSchema }),
  z.object({ type: z.literal('structure:storage'), structureEntityId: eid, storage: z.array(ItemStackSchema.nullable()) }),
  z.object({ type: z.literal('enemy:spawned'), enemyEntityId: eid, enemy: SimEnemySchema }),
  z.object({ type: z.literal('enemy:telegraph'), enemyEntityId: eid, attack: EnemyAttackKindSchema, durationSeconds: z.number() }),
  z.object({ type: z.literal('enemy:attack'), enemyEntityId: eid, attack: EnemyAttackKindSchema }),
  z.object({ type: z.literal('enemy:damaged'), enemyEntityId: eid, amount: z.number(), byPlayerId: pid }),
  z.object({ type: z.literal('enemy:died'), enemyEntityId: eid, drops: z.array(ItemStackSchema), byPlayerId: pid.nullable(), position: Vec2Schema }),
  z.object({ type: z.literal('enemy:retreat'), enemyEntityId: eid }),
  z.object({ type: z.literal('cache:created'), cache: DeathCacheSimSchema }),
  z.object({ type: z.literal('cache:expired'), cacheId: eid }),
  z.object({ type: z.literal('cache:recovered'), cacheId: eid, playerId: pid, items: z.array(ItemStackSchema) }),
  z.object({ type: z.literal('player:skill'), playerId: pid, skillNodeId: z.string() }),
  /** Checkpoint changed (waystone activated, campfire placed or re-activated). Sent to that player only; drives the "checkpoint set" toast and the map marker. */
  z.object({ type: z.literal('player:checkpoint_set'), playerId: pid, checkpoint: CheckpointSchema, source: z.enum(['activated', 'placed']) }),
  z.object({ type: z.literal('hazard:damaged'), playerId: pid, hazardId: z.string(), hazardEntityId: z.string(), amount: z.number() }),
  z.object({ type: z.literal('player:status'), playerId: pid, status: z.enum(['poison_ward', 'warmth']), active: z.boolean(), untilWorldSeconds: z.number().min(0) }),
  z.object({ type: z.literal('island:transition'), playerIds: z.array(pid), fromIslandId: z.string(), toIslandId: z.string() }),
  z.object({ type: z.literal('clock:phase'), phase: DayPhaseSchema }),
  z.object({ type: z.literal('command:rejected'), playerId: pid, commandId: z.string(), reason: z.string() }),
]) satisfies z.ZodType<SimEvent>;

export const WeatherWireSchema = WeatherSchema;
export const ClockWireSchema = WorldClockSchema;
