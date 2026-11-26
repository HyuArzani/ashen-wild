import { describe, expect, it } from 'vitest';
import { checkHarvest, regrowNode, resolveHarvest, type HarvestNodeInfo } from './harvest';
import { addItems, createInventory } from './inventory';
import type { ItemLookup } from './items';
import { createCommandLedger } from './ledger';
import { tileCenter } from './movement';
import type { ResourceNodeState } from './state';

const lookup: ItemLookup = (id) =>
  ({
    branch: { id: 'branch', stackSize: 40, bound: false },
    wood_log: { id: 'wood_log', stackSize: 30, bound: false },
    flint: { id: 'flint', stackSize: 30, bound: false },
    primitive_axe: { id: 'primitive_axe', stackSize: 1, durability: 2, tool: { kind: 'axe', tier: 1, power: 1 }, bound: false },
    stone_pickaxe: { id: 'stone_pickaxe', stackSize: 1, durability: 60, tool: { kind: 'pickaxe', tier: 1, power: 1 }, bound: false },
  })[id];

const tree: HarvestNodeInfo = {
  id: 'young_tree',
  yields: [
    { itemId: 'branch', min: 2, max: 4 },
    { itemId: 'wood_log', min: 1, max: 2 },
  ],
  requiredTool: null,
  bonusTool: { kind: 'axe', yieldMultiplier: 1.5 },
  harvests: 2,
  harvestSeconds: 2,
  respawn: { kind: 'timer', seconds: 100 },
  tags: ['wood'],
};
const flintRock: HarvestNodeInfo = { ...tree, id: 'flint_rock', yields: [{ itemId: 'flint', min: 2, max: 3 }], requiredTool: { kind: 'pickaxe', tier: 1 }, bonusTool: null, harvests: 1, respawn: { kind: 'never' } };

const node = (): ResourceNodeState => ({ id: 'n1', nodeId: 'young_tree', tile: { tx: 5, ty: 5 }, harvestsRemaining: 2, regrowAtWorldSeconds: null });
const at = tileCenter(5, 5);
const far = tileCenter(9, 9);
const fixed = (v: number) => () => v;

describe('harvest rules', () => {
  it('rejects out of range, missing tool and depleted nodes with distinct reasons', () => {
    const inv = createInventory(4);
    expect(checkHarvest(far, node(), tree, inv, lookup).reason).toBe('OUT_OF_RANGE');
    expect(checkHarvest(at, { ...node(), harvestsRemaining: 0 }, tree, inv, lookup).reason).toBe('NODE_DEPLETED');
    const rock = checkHarvest(at, node(), flintRock, inv, lookup);
    expect(rock.reason).toBe('MISSING_TOOL');
    expect(rock.requires).toBe('pickaxe');
  });

  it('grants rolled yields, consumes a harvest and sets regrowth on depletion', () => {
    const inv = createInventory(4);
    const first = resolveHarvest(at, node(), tree, inv, lookup, { nowWorldSeconds: 10, random: fixed(0) });
    if (!first.ok) throw new Error(first.reason);
    expect(first.granted).toEqual([
      { itemId: 'branch', quantity: 2 },
      { itemId: 'wood_log', quantity: 1 },
    ]);
    expect(first.node.harvestsRemaining).toBe(1);
    expect(first.node.regrowAtWorldSeconds).toBeNull();
    const second = resolveHarvest(at, first.node, tree, first.inventory, lookup, { nowWorldSeconds: 20, random: fixed(0.99) });
    if (!second.ok) throw new Error(second.reason);
    expect(second.granted[0]?.quantity).toBe(4);
    expect(second.node.harvestsRemaining).toBe(0);
    expect(second.node.regrowAtWorldSeconds).toBe(120);
    expect(regrowNode(second.node, tree, 119)).toBe(second.node);
    expect(regrowNode(second.node, tree, 120).harvestsRemaining).toBe(2);
  });

  it('applies tool bonus yield and wears the tool, breaking it at zero', () => {
    const inv = addItems(createInventory(6), [{ itemId: 'primitive_axe', quantity: 1 }], lookup).inventory;
    const r1 = resolveHarvest(at, node(), tree, inv, lookup, { nowWorldSeconds: 0, random: fixed(0) });
    if (!r1.ok) throw new Error(r1.reason);
    expect(r1.granted[0]?.quantity).toBe(3); // floor(2 * 1.5)
    expect(r1.toolBroke).toBe(false);
    expect(r1.inventory.slots[0]?.durability).toBe(1);
    const r2 = resolveHarvest(at, node(), tree, r1.inventory, lookup, { nowWorldSeconds: 0, random: fixed(0) });
    if (!r2.ok) throw new Error(r2.reason);
    expect(r2.toolBroke).toBe(true);
    expect(r2.toolItemId).toBe('primitive_axe');
    expect(r2.inventory.slots.some((s) => s?.itemId === 'primitive_axe')).toBe(false);
  });

  it('does nothing when the yield would not fit (scenario 5)', () => {
    let inv = createInventory(1);
    inv = addItems(inv, [{ itemId: 'flint', quantity: 1 }], lookup).inventory;
    const r = resolveHarvest(at, node(), tree, inv, lookup, { nowWorldSeconds: 0, random: fixed(0) });
    expect(r).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
  });

  it('the final harvest can only be claimed once, even by two harvesters (scenario 7)', () => {
    const shared = { ...node(), harvestsRemaining: 1 };
    const a = resolveHarvest(at, shared, tree, createInventory(4), lookup, { nowWorldSeconds: 0, random: fixed(0) });
    if (!a.ok) throw new Error(a.reason);
    const b = resolveHarvest(at, a.node, tree, createInventory(4), lookup, { nowWorldSeconds: 0, random: fixed(0) });
    expect(b).toEqual({ ok: false, reason: 'NODE_DEPLETED' });
  });

  it('repeated command ids are acknowledged without re-applying (scenario 4)', () => {
    const ledger = createCommandLedger(2);
    let state = node();
    let inv = createInventory(4);
    const apply = (commandId: string): void => {
      if (ledger.has(commandId)) return;
      const r = resolveHarvest(at, state, tree, inv, lookup, { nowWorldSeconds: 0, random: fixed(0) });
      ledger.remember(commandId);
      if (r.ok) {
        state = r.node;
        inv = r.inventory;
      }
    };
    apply('cmd-1');
    apply('cmd-1');
    apply('cmd-1');
    expect(state.harvestsRemaining).toBe(1);
    expect(inv.slots.filter(Boolean)).toHaveLength(2);
    apply('cmd-2');
    apply('cmd-3');
    expect(ledger.has('cmd-1')).toBe(false); // evicted, capacity 2
    expect(ledger.size()).toBe(2);
  });
});
