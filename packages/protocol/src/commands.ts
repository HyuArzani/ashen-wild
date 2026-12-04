import { z } from 'zod';
import { CommandIdSchema, EntityIdSchema, EquipmentSlotSchema, IslandIdSchema, RotationSchema, SatchelSlotIndexSchema, TileCoordSchema, FacingSchema } from '@ashen/game-core';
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

/**
 * Where a pack takes its stack from. The client names a slot; the server reads
 * the stack (item, quantity, durability, ...) from its own state. Packing an
 * equipped item unequips it; hotbar references to a packed stack are cleared.
 */
export const PackSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('inventory'), slot: z.number().int().min(0) }),
  z.object({ kind: z.literal('equipment'), slot: EquipmentSlotSchema }),
]);
export type PackSource = z.infer<typeof PackSourceSchema>;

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
  /**
   * M12: move one whole stack into the account satchel. `commandId` is the persisted idempotency key.
   * `satchelSlot: null` takes the lowest free slot; a number names a slot that must be empty (no merging).
   * Accepted at any position, alive or dead, while seated.
   */
  z.object({ ...base, type: z.literal('satchel:pack'), payload: z.object({ source: PackSourceSchema, satchelSlot: SatchelSlotIndexSchema.nullable() }) }),
  /** M12: move one whole satchel stack into the inventory (all-or-nothing). Alive, and within SATCHEL_UNPACK_RANGE_UNITS of a checkpoint-capable place on the current island. `commandId` is the persisted idempotency key. */
  z.object({ ...base, type: z.literal('satchel:unpack'), payload: z.object({ satchelSlot: SatchelSlotIndexSchema }) }),
  z.object({ ...base, type: z.literal('player:cancel_gather'), payload: z.object({}) }),
  z.object({ ...base, type: z.literal('skill:unlock'), payload: z.object({ skillNodeId: SkillNodeIdSchema }) }),
  /**
   * M14: socket the relic in the player's `hotbarSlot` into the Final Gate (`gateEntityId` = the final_gate POI id from
   * `island.pois`). Alive, on the final island, within BOSS_RULES.gateDeliveryRangeUnits of the gate's interact tile. Consumes one relic.
   */
  z.object({ ...base, type: z.literal('gate:deliver'), payload: z.object({ gateEntityId: EntityIdSchema, hotbarSlot: z.number().int().min(0) }) }),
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
  /** island:travel: the destination is in the world's plan but not sailable yet (the final island before two guardians fall). */
  'DESTINATION_LOCKED',
  /** checkpoint:activate: the entity exists but is neither a waystone nor a campfire. */
  'NOT_A_CHECKPOINT',
  /** checkpoint:activate: a campfire placed by another player. */
  'NOT_YOUR_CAMPFIRE',
  /** checkpoint:activate: this is already the active checkpoint. */
  'ALREADY_ACTIVE',
  'INSUFFICIENT_SKILL_POINTS',
  /** satchel:pack: bound, kit, relic, `warden_heart` or unknown item (`packBlockReason` in game-core says which). */
  'NOT_PACKABLE',
  /** satchel:pack: the named inventory/equipment slot is empty or out of range. */
  'UNKNOWN_STACK',
  /** satchel:pack: no free satchel slot, or the named slot is occupied. */
  'SATCHEL_FULL',
  /** satchel:unpack: the named satchel slot is empty. */
  'SATCHEL_SLOT_EMPTY',
  /** satchel:unpack: not within range of a waystone, an owned campfire or the island spawn. (A full inventory is INVENTORY_FULL; a dead player is NOT_ALIVE.) */
  'NOT_AT_CHECKPOINT',
  /** satchel:*: this commandId was already used for a different transfer (other world, direction or slot). A true replay is NOT a rejection. */
  'TRANSFER_KEY_REUSED',
  /** satchel:*: replay of a key whose transfer was rolled back (crash recovery). Nothing moved; retry with a new commandId. */
  'TRANSFER_ABORTED',
  /** satchel:*: the account's satchel store is unavailable or an earlier transfer for this account is still being resolved (BUSY covers a transfer in flight in another world). Safe to retry with the SAME commandId. */
  'SATCHEL_UNAVAILABLE',
  'NOT_EDIBLE',
  /** gate:deliver: the hotbar slot is empty or holds something that is not a guardian relic (warden_heart included). */
  'NOT_A_RELIC',
  /** gate:deliver: a guardian relic the gate does not ask for (the final island's own guardian relic). */
  'RELIC_NOT_REQUIRED',
  /** gate:deliver: this relic is already in its socket. */
  'RELIC_ALREADY_DELIVERED',
  /** gate:deliver: every required relic is in; the gate is open. */
  'GATE_ALREADY_OPEN',
  'BUSY',
  'RATE_LIMITED',
]);
export type CommandRejectReason = z.infer<typeof CommandRejectReasonSchema>;
