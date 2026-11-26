import { BALANCE } from './constants';
import type { ItemLookup } from './items';
import type { Inventory, InventorySlot, ItemStack } from './state';

/**
 * Inventory rules (02_GDD §8). All functions are pure and return new
 * inventories; callers decide whether to commit. Durable items never stack.
 */

export function createInventory(slots: number = BALANCE.inventory.slots, hotbar: number = BALANCE.inventory.hotbarSlots): Inventory {
  return { slots: Array.from({ length: slots }, () => null), hotbar: Array.from({ length: hotbar }, () => null) };
}

export function countItem(inv: Inventory, itemId: string): number {
  return inv.slots.reduce((n, s) => (s && s.itemId === itemId ? n + s.quantity : n), 0);
}

export interface AddResult {
  inventory: Inventory;
  /** Quantities actually placed, per input stack order. */
  added: ItemStack[];
  /** Quantities that did not fit. Empty when everything fit. */
  rejected: ItemStack[];
}

/**
 * Adds stacks, filling existing partial stacks first, then empty slots.
 * `fresh` durability is applied to new durable items. Never silently drops
 * anything: leftovers come back in `rejected` (02 §8, 06 scenario 5).
 */
export function addItems(inv: Inventory, stacks: readonly ItemStack[], lookup: ItemLookup): AddResult {
  const slots = [...inv.slots];
  const added: ItemStack[] = [];
  const rejected: ItemStack[] = [];
  for (const stack of stacks) {
    const info = lookup(stack.itemId);
    if (!info || stack.quantity <= 0) {
      rejected.push(stack);
      continue;
    }
    let remaining = stack.quantity;
    const durable = info.durability !== undefined;
    const max = durable ? 1 : info.stackSize;
    if (!durable) {
      for (let i = 0; i < slots.length && remaining > 0; i += 1) {
        const s = slots[i];
        if (!s || s.itemId !== stack.itemId || s.quantity >= max) continue;
        const take = Math.min(max - s.quantity, remaining);
        slots[i] = { ...s, quantity: s.quantity + take };
        remaining -= take;
      }
    }
    for (let i = 0; i < slots.length && remaining > 0; i += 1) {
      if (slots[i] !== null) continue;
      const take = Math.min(max, remaining);
      const slot: InventorySlot = { itemId: stack.itemId, quantity: take };
      if (durable) slot.durability = info.durability;
      slots[i] = slot;
      remaining -= take;
    }
    const placed = stack.quantity - remaining;
    if (placed > 0) added.push({ itemId: stack.itemId, quantity: placed });
    if (remaining > 0) rejected.push({ itemId: stack.itemId, quantity: remaining });
  }
  return { inventory: { ...inv, slots }, added, rejected };
}

/** True when every stack fits entirely. */
export function canAddAll(inv: Inventory, stacks: readonly ItemStack[], lookup: ItemLookup): boolean {
  return addItems(inv, stacks, lookup).rejected.length === 0;
}

/** Removes exact quantities; fails atomically if any stack is short. */
export function removeItems(inv: Inventory, stacks: readonly ItemStack[]): Inventory | null {
  const slots = [...inv.slots];
  for (const stack of stacks) {
    let remaining = stack.quantity;
    for (let i = slots.length - 1; i >= 0 && remaining > 0; i -= 1) {
      const s = slots[i];
      if (!s || s.itemId !== stack.itemId) continue;
      const take = Math.min(s.quantity, remaining);
      slots[i] = take === s.quantity ? null : { ...s, quantity: s.quantity - take };
      remaining -= take;
    }
    if (remaining > 0) return null;
  }
  return { ...inv, slots, hotbar: inv.hotbar.map((ref) => (ref !== null && slots[ref] === null ? null : ref)) };
}

export type MoveTarget = { kind: 'inventory'; slot: number } | { kind: 'hotbar'; slot: number };

/**
 * Moves or swaps between inventory slots, or assigns an inventory slot to a
 * hotbar reference. Partial moves merge into same-item stacks. Hotbar
 * references follow their items when slots swap.
 */
export function moveItem(inv: Inventory, from: MoveTarget, to: MoveTarget, quantity: number | null, lookup: ItemLookup): Inventory | null {
  if (from.kind === 'hotbar' && to.kind === 'hotbar') {
    if (!validHotbar(inv, from.slot) || !validHotbar(inv, to.slot)) return null;
    const hotbar = [...inv.hotbar];
    const a = hotbar[from.slot] ?? null;
    hotbar[from.slot] = hotbar[to.slot] ?? null;
    hotbar[to.slot] = a;
    return { ...inv, hotbar };
  }
  if (from.kind === 'inventory' && to.kind === 'hotbar') {
    if (!validSlot(inv, from.slot) || !validHotbar(inv, to.slot) || inv.slots[from.slot] === null) return null;
    const hotbar = inv.hotbar.map((ref) => (ref === from.slot ? null : ref));
    hotbar[to.slot] = from.slot;
    return { ...inv, hotbar };
  }
  if (from.kind === 'hotbar' && to.kind === 'inventory') {
    if (!validHotbar(inv, from.slot)) return null;
    const hotbar = [...inv.hotbar];
    hotbar[from.slot] = null;
    return { ...inv, hotbar };
  }
  if (from.kind === 'inventory' && to.kind === 'inventory') {
    if (!validSlot(inv, from.slot) || !validSlot(inv, to.slot) || from.slot === to.slot) return null;
    const source = inv.slots[from.slot];
    if (!source) return null;
    const dest = inv.slots[to.slot] ?? null;
    const slots = [...inv.slots];
    const info = lookup(source.itemId);
    const max = info && info.durability === undefined ? info.stackSize : 1;
    const moving = Math.min(source.quantity, quantity ?? source.quantity);
    if (dest && dest.itemId === source.itemId && source.durability === undefined && dest.quantity < max) {
      const take = Math.min(max - dest.quantity, moving);
      slots[to.slot] = { ...dest, quantity: dest.quantity + take };
      slots[from.slot] = take === source.quantity ? null : { ...source, quantity: source.quantity - take };
      return { ...inv, slots, hotbar: inv.hotbar.map((ref) => (ref === from.slot && slots[from.slot] === null ? null : ref)) };
    }
    if (moving < source.quantity && dest === null) {
      slots[to.slot] = { ...source, quantity: moving };
      slots[from.slot] = { ...source, quantity: source.quantity - moving };
      return { ...inv, slots };
    }
    slots[to.slot] = source;
    slots[from.slot] = dest;
    const hotbar = inv.hotbar.map((ref) => (ref === from.slot ? to.slot : ref === to.slot ? (dest ? from.slot : null) : ref));
    return { ...inv, slots, hotbar };
  }
  return null;
}

const validSlot = (inv: Inventory, i: number): boolean => Number.isInteger(i) && i >= 0 && i < inv.slots.length;
const validHotbar = (inv: Inventory, i: number): boolean => Number.isInteger(i) && i >= 0 && i < inv.hotbar.length;

export interface ToolMatch {
  slot: number;
  itemId: string;
  tier: number;
  power: number;
  durability: number;
}

/** Best tool of `kind` in the inventory: highest tier, then highest power, then most durability. */
export function findBestTool(inv: Inventory, kind: string, lookup: ItemLookup): ToolMatch | null {
  let best: ToolMatch | null = null;
  inv.slots.forEach((s, slot) => {
    if (!s) return;
    const info = lookup(s.itemId);
    if (!info?.tool || info.tool.kind !== kind) return;
    const candidate: ToolMatch = { slot, itemId: s.itemId, tier: info.tool.tier, power: info.tool.power, durability: s.durability ?? info.durability ?? 0 };
    if (!best || candidate.tier > best.tier || (candidate.tier === best.tier && (candidate.power > best.power || (candidate.power === best.power && candidate.durability > best.durability)))) best = candidate;
  });
  return best;
}

/** Reduces a tool's durability; removes it when it reaches zero. Returns whether it broke. */
export function wearTool(inv: Inventory, slot: number, amount: number): { inventory: Inventory; broke: boolean } {
  const s = inv.slots[slot];
  if (!s || s.durability === undefined || amount <= 0) return { inventory: inv, broke: false };
  const next = s.durability - amount;
  const slots = [...inv.slots];
  if (next <= 0) {
    slots[slot] = null;
    return { inventory: { ...inv, slots, hotbar: inv.hotbar.map((ref) => (ref === slot ? null : ref)) }, broke: true };
  }
  slots[slot] = { ...s, durability: next };
  return { inventory: { ...inv, slots }, broke: false };
}
