import { z } from 'zod';
import type { ItemInfo } from './items';
import { InventorySlotSchema } from './state';

/**
 * Satchel rules shared by the server and the web UI (02 §18, 05 §18). Pure.
 *
 * The satchel is 4 slots, each empty or ONE whole stack. A stack is exactly an
 * inventory stack (`InventorySlot`: itemId, quantity, durability, and any
 * per-instance field a later milestone adds to that schema, such as M24 gem or
 * enhancement state), so a trip through the satchel neither resets nor drops
 * anything. Never copy the fields by hand: always move the parsed slot object.
 */

export const SATCHEL_SLOTS = 4;

/** Unpacking works within this many units of any checkpoint-capable place on the player's island (waystone, own campfire, island spawn). Equals the 05 §15 activation range. */
export const SATCHEL_UNPACK_RANGE_UNITS = 48;

/** A satchel stack: the same shape and validation as an inventory stack. */
export const SatchelStackSchema = InventorySlotSchema;
export type SatchelStack = z.infer<typeof SatchelStackSchema>;

export const SatchelSlotsSchema = z.array(SatchelStackSchema.nullable()).length(SATCHEL_SLOTS);
export type SatchelSlots = z.infer<typeof SatchelSlotsSchema>;

/** Index of a satchel slot, 0 to 3. */
export const SatchelSlotIndexSchema = z.number().int().min(0).max(SATCHEL_SLOTS - 1);

export function emptySatchelSlots(): SatchelSlots {
  return Array.from({ length: SATCHEL_SLOTS }, () => null);
}

/** Why an item cannot be packed. `category` values are matched as plain strings so relics (M14) need no game-core change. */
export type PackBlockReason = 'unknown_item' | 'bound' | 'kit' | 'relic' | 'warden_heart';

/** Named in 05 §18 independently of `bound`; M14 should still mark it `bound`. */
const WARDEN_HEART_ID = 'warden_heart';

/** First reason that blocks packing, or null when the item may go in the satchel. An unknown item (no definition) is never packable. */
export function packBlockReason(info: Pick<ItemInfo, 'id' | 'category' | 'bound' | 'placesStructure'> | undefined): PackBlockReason | null {
  if (!info) return 'unknown_item';
  if (info.id === WARDEN_HEART_ID) return 'warden_heart';
  if (info.bound) return 'bound';
  if (info.category === 'kit' || info.placesStructure !== undefined) return 'kit';
  if (info.category === 'relic') return 'relic';
  return null;
}

/** The one packability rule. `@ashen/game-data` ItemDefinition satisfies the parameter structurally. */
export function isPackable(info: Pick<ItemInfo, 'id' | 'category' | 'bound' | 'placesStructure'> | undefined): boolean {
  return packBlockReason(info) === null;
}
