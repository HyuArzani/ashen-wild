import { z } from 'zod';
import { CommandIdSchema, EntityIdSchema, IslandIdSchema, RotationSchema, TileCoordSchema, FacingSchema } from '@ashen/game-core';
import { RecipeIdSchema, SkillNodeIdSchema, StructureIdSchema } from '@ashen/game-data';

/**
 * Client -> server intents (04_TECHNICAL_DESIGN §4). The server validates
 * every field; nothing here is trusted. `commandId` doubles as the
 * idempotency key for mutations; `sequence` orders commands per client.
 */

const base = {
  commandId: CommandIdSchema,
  sequence: z.number().int().min(0),
};

/** Unit-length or zero movement vector; server clamps and applies speed. */
const MoveVectorSchema = z
  .object({ x: z.number().min(-1).max(1), y: z.number().min(-1).max(1) })
  .refine((v) => v.x * v.x + v.y * v.y <= 1.0001, 'move vector must be unit length or shorter');

export const ContainerRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inventory'), slot: z.number().int().min(0) }),
  z.object({ kind: z.literal('hotbar'), slot: z.number().int().min(0) }),
  z.object({ kind: z.literal('equipment'), slot: z.enum(['main_hand', 'body']) }),
  z.object({ kind: z.literal('structure'), entityId: EntityIdSchema, slot: z.number().int().min(0) }),
]);
export type ContainerRef = z.infer<typeof ContainerRefSchema>;

export const PlayerCommandSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('player:move'), payload: z.object({ move: MoveVectorSchema, facing: FacingSchema, clientTick: z.number().int().min(0) }) }),
  z.object({ ...base, type: z.literal('player:interact'), payload: z.object({ targetEntityId: EntityIdSchema }) }),
  z.object({ ...base, type: z.literal('player:attack'), payload: z.object({ facing: FacingSchema }) }),
  z.object({ ...base, type: z.literal('player:dodge'), payload: z.object({ direction: MoveVectorSchema }) }),
  z.object({ ...base, type: z.literal('player:use_ability'), payload: z.object({}) }),
  z.object({ ...base, type: z.literal('player:use_item'), payload: z.object({ hotbarSlot: z.number().int().min(0) }) }),
  z.object({ ...base, type: z.literal('inventory:move_item'), payload: z.object({ from: ContainerRefSchema, to: ContainerRefSchema, quantity: z.number().int().min(1).nullable() }) }),
  z.object({ ...base, type: z.literal('craft:request'), payload: z.object({ recipeId: RecipeIdSchema, stationEntityId: EntityIdSchema.nullable() }) }),
  z.object({ ...base, type: z.literal('structure:place'), payload: z.object({ structureId: StructureIdSchema, tile: TileCoordSchema, rotation: RotationSchema }) }),
  z.object({ ...base, type: z.literal('island:travel'), payload: z.object({ dockEntityId: EntityIdSchema, destinationIslandId: IslandIdSchema }) }),
  z.object({ ...base, type: z.literal('player:respawn'), payload: z.object({}) }),
  /** M11: set the checkpoint to a waystone POI id or a campfire structure id the player owns. */
  z.object({ ...base, type: z.literal('checkpoint:activate'), payload: z.object({ entityId: EntityIdSchema }) }),
  z.object({ ...base, type: z.literal('player:cancel_gather'), payload: z.object({}) }),
  z.object({ ...base, type: z.literal('skill:unlock'), payload: z.object({ skillNodeId: SkillNodeIdSchema }) }),
]);
export type PlayerCommand = z.infer<typeof PlayerCommandSchema>;
export type PlayerCommandType = PlayerCommand['type'];

/** Why the server rejected a command. Stable strings; clients map them to UI copy. */
export const CommandRejectReasonSchema = z.enum([
  'DUPLICATE_COMMAND',
  'OUT_OF_ORDER',
  'NOT_ALIVE',
  'OUT_OF_RANGE',
  'COOLDOWN',
  'INSUFFICIENT_STAMINA',
  'INVALID_TARGET',
  'MISSING_TOOL',
  'NODE_DEPLETED',
  'INVENTORY_FULL',
  'INSUFFICIENT_INGREDIENTS',
  'RECIPE_LOCKED',
  'WRONG_STATION',
  'INVALID_PLACEMENT',
  'INVALID_DESTINATION',
  /** checkpoint:activate: the entity exists but is neither a waystone nor a campfire. */
  'NOT_A_CHECKPOINT',
  /** checkpoint:activate: a campfire placed by another player. */
  'NOT_YOUR_CAMPFIRE',
  /** checkpoint:activate: this is already the active checkpoint. */
  'ALREADY_ACTIVE',
  'INSUFFICIENT_SKILL_POINTS',
  'NOT_EDIBLE',
  'BUSY',
  'RATE_LIMITED',
]);
export type CommandRejectReason = z.infer<typeof CommandRejectReasonSchema>;
