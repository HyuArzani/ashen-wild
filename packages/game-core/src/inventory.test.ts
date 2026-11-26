import { describe, expect, it } from 'vitest';
import { addItems, canAddAll, countItem, createInventory, findBestTool, moveItem, removeItems, wearTool } from './inventory';
import type { ItemLookup } from './items';

const lookup: ItemLookup = (id) =>
  ({
    branch: { id: 'branch', stackSize: 40, bound: false },
    stone: { id: 'stone', stackSize: 30, bound: false },
    primitive_axe: { id: 'primitive_axe', stackSize: 1, durability: 60, tool: { kind: 'axe', tier: 1, power: 1 }, bound: false },
    reinforced_axe: { id: 'reinforced_axe', stackSize: 1, durability: 120, tool: { kind: 'axe', tier: 2, power: 2 }, bound: false },
  })[id];

describe('inventory rules', () => {
  it('stacks up to the stack size and spills into new slots', () => {
    const inv = createInventory(3);
    const r = addItems(inv, [{ itemId: 'branch', quantity: 50 }], lookup);
    expect(r.rejected).toEqual([]);
    expect(r.inventory.slots.map((s) => s?.quantity ?? 0)).toEqual([40, 10, 0]);
    expect(countItem(r.inventory, 'branch')).toBe(50);
  });

  it('never silently drops items when full (scenario 5)', () => {
    const inv = createInventory(2);
    const r = addItems(inv, [{ itemId: 'branch', quantity: 85 }], lookup);
    expect(r.added).toEqual([{ itemId: 'branch', quantity: 80 }]);
    expect(r.rejected).toEqual([{ itemId: 'branch', quantity: 5 }]);
    expect(canAddAll(r.inventory, [{ itemId: 'stone', quantity: 1 }], lookup)).toBe(false);
  });

  it('gives durable items full durability and one per slot', () => {
    const r = addItems(createInventory(4), [{ itemId: 'primitive_axe', quantity: 2 }], lookup);
    expect(r.inventory.slots.filter(Boolean)).toEqual([
      { itemId: 'primitive_axe', quantity: 1, durability: 60 },
      { itemId: 'primitive_axe', quantity: 1, durability: 60 },
    ]);
  });

  it('removes atomically', () => {
    const inv = addItems(createInventory(4), [{ itemId: 'branch', quantity: 5 }], lookup).inventory;
    expect(removeItems(inv, [{ itemId: 'branch', quantity: 6 }])).toBeNull();
    const after = removeItems(inv, [{ itemId: 'branch', quantity: 5 }]);
    expect(after?.slots.every((s) => s === null)).toBe(true);
  });

  it('moves, swaps and merges while keeping hotbar references attached to items', () => {
    let inv = addItems(createInventory(4, 2), [{ itemId: 'branch', quantity: 10 }, { itemId: 'stone', quantity: 3 }], lookup).inventory;
    inv = moveItem(inv, { kind: 'inventory', slot: 0 }, { kind: 'hotbar', slot: 1 }, null, lookup) ?? inv;
    expect(inv.hotbar).toEqual([null, 0]);
    inv = moveItem(inv, { kind: 'inventory', slot: 0 }, { kind: 'inventory', slot: 1 }, null, lookup) ?? inv;
    expect(inv.slots[1]?.itemId).toBe('branch');
    expect(inv.slots[0]?.itemId).toBe('stone');
    expect(inv.hotbar).toEqual([null, 1]);
    inv = moveItem(inv, { kind: 'inventory', slot: 1 }, { kind: 'inventory', slot: 3 }, 4, lookup) ?? inv;
    expect(inv.slots[1]?.quantity).toBe(6);
    expect(inv.slots[3]?.quantity).toBe(4);
    inv = moveItem(inv, { kind: 'inventory', slot: 3 }, { kind: 'inventory', slot: 1 }, null, lookup) ?? inv;
    expect(inv.slots[1]?.quantity).toBe(10);
    expect(inv.slots[3]).toBeNull();
    expect(moveItem(inv, { kind: 'inventory', slot: 9 }, { kind: 'inventory', slot: 1 }, null, lookup)).toBeNull();
  });

  it('picks the best tool and wears it down until it breaks', () => {
    let inv = addItems(createInventory(4, 1), [{ itemId: 'primitive_axe', quantity: 1 }, { itemId: 'reinforced_axe', quantity: 1 }], lookup).inventory;
    inv = moveItem(inv, { kind: 'inventory', slot: 0 }, { kind: 'hotbar', slot: 0 }, null, lookup) ?? inv;
    expect(findBestTool(inv, 'axe', lookup)?.itemId).toBe('reinforced_axe');
    expect(findBestTool(inv, 'pickaxe', lookup)).toBeNull();
    const worn = wearTool(inv, 0, 59);
    expect(worn.broke).toBe(false);
    expect(worn.inventory.slots[0]?.durability).toBe(1);
    const broken = wearTool(worn.inventory, 0, 1);
    expect(broken.broke).toBe(true);
    expect(broken.inventory.slots[0]).toBeNull();
    expect(broken.inventory.hotbar).toEqual([null]);
  });
});
