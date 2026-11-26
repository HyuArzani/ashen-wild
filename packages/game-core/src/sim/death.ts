import { BALANCE } from '../constants';
import type { ItemLookup } from '../items';
import type { Inventory, ItemStack } from '../state';
import type { DeathCacheSim, SimPlayer } from './state';

/**
 * Death penalty (02_GDD §11): drop a recoverable cache holding a fraction of
 * each eligible (non-bound) stack, rounded down. Durable items are never
 * dropped (they are the player's equipment).
 */
export function computeDeathDrop(inv: Inventory, lookup: ItemLookup, fraction: number = BALANCE.death.cacheDropFraction): { inventory: Inventory; dropped: ItemStack[] } {
  const slots = [...inv.slots];
  const dropped: ItemStack[] = [];
  slots.forEach((s, i) => {
    if (!s) return;
    const info = lookup(s.itemId);
    if (!info || info.bound || s.durability !== undefined || info.durability !== undefined) return;
    const qty = Math.floor(s.quantity * fraction);
    if (qty <= 0) return;
    dropped.push({ itemId: s.itemId, quantity: qty });
    slots[i] = qty === s.quantity ? null : { ...s, quantity: s.quantity - qty };
  });
  return { inventory: { ...inv, slots, hotbar: inv.hotbar.map((ref) => (ref !== null && slots[ref] === null ? null : ref)) }, dropped };
}

export function createDeathCache(id: string, player: SimPlayer, items: ItemStack[], now: number): DeathCacheSim {
  return { id, ownerPlayerId: player.id, position: { ...player.position }, items, expiresAt: now + BALANCE.death.cacheLifetimeSeconds, recovered: false };
}
