import { z } from 'zod';
import {
  EntityIdSchema,
  FacingSchema,
  PlayerIdSchema,
  Vec2Schema,
  type BossAttackView,
  type BossView,
  type BossWorldView,
  type BossZoneView,
  type FinalGateView,
  type GuardianView,
  type RoamingMarkerView,
  type TelegraphGeometry,
} from '@ashen/game-core';

/**
 * M14 boss wire shapes (protocol 8). Zod mirrors of the game-core views; `satisfies` keeps them in lock-step. Positions and
 * lengths are world units (32 per tile); times are the island's world seconds (`snapshot.worldSeconds`) unless noted.
 */

export const BossKindWireSchema = z.enum(['guardian', 'roaming', 'final']);
export const BossAiStateSchema = z.enum(['idle', 'engaged', 'telegraph', 'active', 'recovery', 'stagger', 'hidden', 'returning', 'dead']);
export const AfflictionKindSchema = z.enum(['slow', 'poison', 'burn']);

const units = z.number().min(0);

export const TelegraphGeometrySchema = z.discriminatedUnion('shape', [
  z.object({ shape: z.literal('line'), origin: Vec2Schema, direction: Vec2Schema, lengthUnits: units, widthUnits: units }),
  z.object({ shape: z.literal('cone'), origin: Vec2Schema, direction: Vec2Schema, radiusUnits: units, angleDegrees: z.number().min(0).max(360) }),
  z.object({ shape: z.literal('ring'), centers: z.array(Vec2Schema).min(1), radiusUnits: units }),
  z.object({ shape: z.literal('zone'), centers: z.array(Vec2Schema).min(1), radiusUnits: units, safe: z.boolean() }),
  z.object({ shape: z.literal('pull'), origin: Vec2Schema, direction: Vec2Schema, lengthUnits: units, widthUnits: units, pullUnits: units }),
]) satisfies z.ZodType<TelegraphGeometry>;

export const BossAttackViewSchema = z.object({
  attackId: z.string().min(1),
  geometry: TelegraphGeometrySchema,
  telegraphStartsAt: z.number(),
  activeStartsAt: z.number(),
  activeEndsAt: z.number(),
  recoveryEndsAt: z.number(),
  hitTimes: z.array(z.number()),
}) satisfies z.ZodType<BossAttackView>;

export const BossViewSchema = z.object({
  id: EntityIdSchema,
  bossId: z.string().min(1),
  kind: BossKindWireSchema,
  position: Vec2Schema,
  facing: FacingSchema,
  health: z.number().min(0),
  maxHealth: z.number().positive(),
  phase: z.number().int().min(0),
  phaseCount: z.number().int().min(1),
  ai: BossAiStateSchema,
  stateUntil: z.number(),
  isEcho: z.boolean(),
  arenaCenter: Vec2Schema,
  arenaRadiusUnits: units,
  attack: BossAttackViewSchema.nullable(),
  targetPlayerId: PlayerIdSchema.nullable(),
  healthScaled: z.boolean(),
}) satisfies z.ZodType<BossView>;

export const BossZoneGeometrySchema = z.discriminatedUnion('shape', [
  z.object({ shape: z.literal('line'), origin: Vec2Schema, direction: Vec2Schema, lengthUnits: units, widthUnits: units }),
  z.object({ shape: z.literal('circle'), center: Vec2Schema, radiusUnits: units }),
]);

export const BossZoneViewSchema = z.object({
  id: z.string().min(1),
  ownerBossEntityId: EntityIdSchema,
  kind: z.string().min(1),
  geometry: BossZoneGeometrySchema,
  createdAt: z.number(),
  until: z.number(),
  blocksMovement: z.boolean(),
  pulse: z.object({ cycleSeconds: z.number().positive(), telegraphSeconds: z.number().min(0), burstSeconds: z.number().min(0) }).nullable(),
}) satisfies z.ZodType<BossZoneView>;

export const GuardianViewSchema = z.object({
  islandId: z.string().min(1),
  bossId: z.string().min(1),
  alive: z.boolean(),
  respawnsAt: z.number().nullable(),
  relicClaimed: z.boolean(),
}) satisfies z.ZodType<GuardianView>;

export const RoamingMarkerViewSchema = z.object({
  bossEntityId: EntityIdSchema,
  bossId: z.string().min(1),
  islandId: z.string().min(1),
  center: Vec2Schema,
  radiusUnits: units,
}) satisfies z.ZodType<RoamingMarkerView>;

export const FinalGateViewSchema = z.object({
  islandId: z.string().min(1),
  /** The final_gate POI id, or '' while the final island has not been generated yet ("not located yet": read it from `island.pois` on arrival). */
  gateEntityId: z.string(),
  requiredRelicIds: z.array(z.string().min(1)),
  deliveredRelicIds: z.array(z.string().min(1)),
  open: z.boolean(),
}) satisfies z.ZodType<FinalGateView>;

export const BossWorldViewSchema = z.object({
  guardians: z.array(GuardianViewSchema),
  roaming: z.array(RoamingMarkerViewSchema),
  gate: FinalGateViewSchema.nullable(),
  wardenDefeated: z.boolean(),
}) satisfies z.ZodType<BossWorldView>;

/** Strips server-only bookkeeping from a SimBoss (or anything shaped like a BossView). */
export function toBossView(b: BossView): BossView {
  return {
    id: b.id,
    bossId: b.bossId,
    kind: b.kind,
    position: b.position,
    facing: b.facing,
    health: b.health,
    maxHealth: b.maxHealth,
    phase: b.phase,
    phaseCount: b.phaseCount,
    ai: b.ai,
    stateUntil: b.stateUntil,
    isEcho: b.isEcho,
    arenaCenter: b.arenaCenter,
    arenaRadiusUnits: b.arenaRadiusUnits,
    attack: b.attack,
    targetPlayerId: b.targetPlayerId,
    healthScaled: b.healthScaled,
  };
}

/** Strips server-only damage bookkeeping from a SimBossZone. */
export function toBossZoneView(z: BossZoneView): BossZoneView {
  return { id: z.id, ownerBossEntityId: z.ownerBossEntityId, kind: z.kind, geometry: z.geometry, createdAt: z.createdAt, until: z.until, blocksMovement: z.blocksMovement, pulse: z.pulse };
}
