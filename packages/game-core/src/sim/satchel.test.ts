import { describe, expect, it } from 'vitest';
import { createInventory } from '../inventory';
import { withWholeStack, withoutStack } from './satchel';
import type { ItemInfo } from '../items';
import type { SimPlayer } from './state';

const lookup = (id: string): ItemInfo | undefined =>
  id === 'axe' ? { id, stackSize: 1, durability: 100, category: 'tool', bound: false } : id === 'log' ? { id, stackSize: 99, category: 'resource', bound: false } : undefined;

const player = (inv = createInventory()): SimPlayer => ({ inventory: inv, equipment: { main_hand: null, body: null } }) as unknown as SimPlayer;

describe('satchel sim helpers', () => {
  it('removes an inventory stack and clears hotbar references; unequips equipment', () => {
    const inv = createInventory();
    inv.slots[2] = { itemId: 'axe', quantity: 1, durability: 40 };
    inv.hotbar[0] = 2;
    const p = withoutStack(player(inv), { kind: 'inventory', slot: 2 });
    expect(p.inventory.slots[2]).toBeNull();
    expect(p.inventory.hotbar[0]).toBeNull();
    const q = withoutStack({ ...player(), equipment: { main_hand: { itemId: 'axe', quantity: 1, durability: 9 }, body: null } }, { kind: 'equipment', slot: 'main_hand' });
    expect(q.equipment.main_hand).toBeNull();
  });
  it('adds a durable stack whole into an empty slot with its durability, and refuses when none is free', () => {
    const inv = withWholeStack(createInventory(), { itemId: 'axe', quantity: 1, durability: 40 }, lookup);
    expect(inv?.slots[0]).toEqual({ itemId: 'axe', quantity: 1, durability: 40 });
    const full = { ...createInventory(), slots: createInventory().slots.map(() => ({ itemId: 'log', quantity: 99 })) };
    expect(withWholeStack(full, { itemId: 'axe', quantity: 1, durability: 40 }, lookup)).toBeNull();
  });
  it('is all-or-nothing for plain stacks and merges into partial stacks', () => {
    const inv = createInventory();
    inv.slots[0] = { itemId: 'log', quantity: 90 };
    expect(withWholeStack(inv, { itemId: 'log', quantity: 20 }, lookup)?.slots.map((s) => s?.quantity).slice(0, 2)).toEqual([99, 11]);
    const nearlyFull = { ...createInventory(), slots: createInventory().slots.map(() => ({ itemId: 'log', quantity: 98 })) };
    expect(withWholeStack(nearlyFull, { itemId: 'log', quantity: 21 }, lookup)).toBeNull();
    expect(withWholeStack(inv, { itemId: 'mystery', quantity: 1 }, lookup)).toBeNull();
  });
});
