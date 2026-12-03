import type { ItemLookup } from '../items';
import { addItems } from '../inventory';
import { SATCHEL_UNPACK_RANGE_UNITS, type SatchelStack } from '../satchel';
import type { EquipmentSlot, Inventory } from '../state';
import { footprintCenter } from '../structures';
import type { WaystoneSite } from './checkpoint';
import type { SimContent } from './content';
import type { IslandSim, SimPlayer } from './state';

/** Where a pack takes its stack from (mirrors the protocol's PackSource). */
export type PackSourceRef = { kind: 'inventory'; slot: number } | { kind: 'equipment'; slot: EquipmentSlot };

/** True within SATCHEL_UNPACK_RANGE_UNITS of any waystone, a campfire (camp_anchor) the player owns, or the island spawn. */
export function isNearCheckpointSite(sim: IslandSim, player: SimPlayer, waystones: readonly WaystoneSite[], content: SimContent): boolean {
  const near = (at: { x: number; y: number }): boolean => Math.hypot(at.x - player.position.x, at.y - player.position.y) <= SATCHEL_UNPACK_RANGE_UNITS;
  if (near(sim.spawn)) return true;
  if (waystones.some((w) => near(w.position))) return true;
  for (const s of Object.values(sim.structures)) {
    if (s.ownerPlayerId !== player.id) continue;
    const info = content.structure(s.structureId);
    if (info?.functions.includes('camp_anchor') && near(footprintCenter(s.tile, info.footprint, s.rotation))) return true;
  }
  return false;
}

/** The whole stack a pack would take, or null when the slot is empty or out of range. */
export function stackAt(player: SimPlayer, source: PackSourceRef): SatchelStack | null {
  const s = source.kind === 'inventory' ? (Number.isInteger(source.slot) ? player.inventory.slots[source.slot] : undefined) : player.equipment[source.slot];
  return s ? { ...s } : null;
}

/** Removes the source stack: an inventory slot is emptied and hotbar references to it cleared (as a drop does); equipment is unequipped. */
export function withoutStack(player: SimPlayer, source: PackSourceRef): SimPlayer {
  if (source.kind === 'equipment') return { ...player, equipment: { ...player.equipment, [source.slot]: null } };
  const slots = [...player.inventory.slots];
  slots[source.slot] = null;
  return { ...player, inventory: { ...player.inventory, slots, hotbar: player.inventory.hotbar.map((ref) => (ref === source.slot ? null : ref)) } };
}

/**
 * Adds one whole stack, all or nothing, keeping every per-instance field. A stack
 * with durability (or any field beyond itemId and quantity) is a unique instance
 * and needs an empty slot; plain stacks use the normal merge rules.
 */
export function withWholeStack(inv: Inventory, stack: SatchelStack, lookup: ItemLookup): Inventory | null {
  const info = lookup(stack.itemId);
  if (!info) return null;
  const unique = info.durability !== undefined || Object.keys(stack).some((k) => k !== 'itemId' && k !== 'quantity');
  if (unique) {
    const i = inv.slots.findIndex((s) => s === null);
    if (i < 0) return null;
    const slots = [...inv.slots];
    slots[i] = { ...stack };
    return { ...inv, slots };
  }
  const r = addItems(inv, [{ itemId: stack.itemId, quantity: stack.quantity }], lookup);
  return r.rejected.length === 0 ? r.inventory : null;
}
