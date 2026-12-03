import { describe, expect, it } from 'vitest';
import { addItems, countItem, createInventory } from './inventory';
import type { ItemInfo } from './items';
import { tileCenter } from './movement';
import type { ItemStack, StructureState } from './state';
import type { SimContent, StructureInfo } from './sim/content';
import type { IslandSim, SimPlayer } from './sim/state';
import { footprintTiles, lightAt, moveBetweenPlayerAndStorage, nearestStructure, placeStructure, stationsInReach, structureOccupies, validatePlacement } from './structures';

const items: Record<string, ItemInfo> = {
  plant_fiber: { id: 'plant_fiber', stackSize: 40, bound: false },
  rope: { id: 'rope', stackSize: 20, bound: false },
  wood_log: { id: 'wood_log', stackSize: 30, bound: false },
  campfire_kit: { id: 'campfire_kit', stackSize: 5, placesStructure: 'campfire', bound: false },
  storage_box_kit: { id: 'storage_box_kit', stackSize: 5, placesStructure: 'storage_box', bound: false },
};

const campfire: StructureInfo = {
  id: 'campfire',
  footprint: { width: 2, height: 2 },
  functions: ['cooking', 'light', 'camp_anchor', 'crafting_station'],
  station: 'campfire',
  storageSlots: null,
  kitItemId: 'campfire_kit',
  lightRadiusUnits: 160,
};
const storageBox: StructureInfo = {
  id: 'storage_box',
  footprint: { width: 2, height: 1 },
  functions: ['storage'],
  station: null,
  storageSlots: 4,
  kitItemId: 'storage_box_kit',
  lightRadiusUnits: null,
};
const structures: Record<string, StructureInfo> = { campfire, storage_box: storageBox };

const content: SimContent = {
  item: (id) => items[id],
  node: () => undefined,
  recipe: () => undefined,
  recipes: () => [],
  structure: (id) => structures[id],
  enemy: () => undefined,
  character: () => undefined,
  milestone: () => undefined,
  skill: () => undefined,
};

function makePlayer(stacks: readonly ItemStack[] = [], position = { x: 48, y: 48 }): SimPlayer {
  const inventory = addItems(createInventory(10, 3), stacks, (id) => items[id]).inventory;
  return {
    id: 'p1',
    userId: 'u1',
    characterId: 'forager',
    displayName: 'Ash',
    islandId: 'isle',
    position,
    facing: 's',
    vitals: { health: 100, hunger: 100, stamina: 100 },
    lifeState: 'alive',
    inventory,
    equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [],
    unlockedSkillIds: [],
    skillPoints: 0,
    respawnPoint: { islandId: 'isle', position },
    checkpoint: { islandId: 'isle', kind: 'spawn', entityId: null },
    deathCacheIds: [],
    milestoneIds: [],
    discoveredItemIds: [],
    discoveredPoiIds: [],
    attackReadyAt: 0,
    dodgeUntil: 0,
    invulnerableUntil: 0,
    abilityReadyAt: 0,
    quickHarvestUntil: 0,
    gather: null,
    respawnAt: null,
    starvingSeconds: 0,
    lastDamagedAt: 0,
  };
}

function makeSim(player: SimPlayer): IslandSim {
  return {
    islandId: 'isle',
    worldSeconds: 0,
    clock: { day: 0, secondsIntoCycle: 0 },
    weather: 'clear',
    bounds: { widthTiles: 32, heightTiles: 32 },
    spawn: { x: 48, y: 48 },
    players: { [player.id]: player },
    nodes: {},
    structures: {},
    enemies: {},
    zones: [],
    healingZones: [],
    deathCaches: {},
    nextSerial: 1,
  };
}

const buildable = (): boolean => true;
const free = (): boolean => false;
const RANGE = 64;

function place(sim: IslandSim, structureId: string, origin = { tx: 1, ty: 1 }, rotation: 0 | 90 | 180 | 270 = 0) {
  return placeStructure({ sim, playerId: 'p1', origin, structureId, rotation, content, isBuildable: buildable, occupied: structureOccupies(sim, content), maxRangeUnits: RANGE });
}

describe('footprintTiles', () => {
  it('lists tiles from the top-left origin and swaps axes at 90/270', () => {
    expect(footprintTiles({ tx: 3, ty: 4 }, storageBox.footprint, 0)).toEqual([
      { tx: 3, ty: 4 },
      { tx: 4, ty: 4 },
    ]);
    expect(footprintTiles({ tx: 3, ty: 4 }, storageBox.footprint, 90)).toEqual([
      { tx: 3, ty: 4 },
      { tx: 3, ty: 5 },
    ]);
    expect(footprintTiles({ tx: 3, ty: 4 }, storageBox.footprint, 180)).toHaveLength(2);
    expect(footprintTiles({ tx: 0, ty: 0 }, campfire.footprint, 270)).toHaveLength(4);
  });
});

describe('validatePlacement', () => {
  const base = { player: { x: 48, y: 48 }, origin: { tx: 1, ty: 1 }, structure: campfire, rotation: 0 as const, isBuildable: buildable, occupied: free, maxRangeUnits: RANGE };

  it('accepts a clear, buildable footprint in range', () => {
    const r = validatePlacement(base);
    expect(r.ok).toBe(true);
    expect(r.tiles).toHaveLength(4);
  });

  it('rejects unbuildable tiles and returns the footprint', () => {
    const r = validatePlacement({ ...base, isBuildable: (tx, ty) => !(tx === 2 && ty === 2) });
    expect(r).toMatchObject({ ok: false, reason: 'INVALID_PLACEMENT' });
    expect(r.tiles).toHaveLength(4);
  });

  it('rejects occupied tiles', () => {
    const r = validatePlacement({ ...base, occupied: (tx, ty) => tx === 1 && ty === 2 });
    expect(r).toMatchObject({ ok: false, reason: 'INVALID_PLACEMENT' });
  });

  it('rejects footprints whose centre is out of range', () => {
    const r = validatePlacement({ ...base, origin: { tx: 10, ty: 10 } });
    expect(r).toMatchObject({ ok: false, reason: 'OUT_OF_RANGE' });
    expect(r.tiles[0]).toEqual({ tx: 10, ty: 10 });
  });
});

describe('placeStructure', () => {
  it('consumes the kit, mints an id and records the structure', () => {
    const sim = makeSim(makePlayer([{ itemId: 'campfire_kit', quantity: 2 }]));
    const r = place(sim, 'campfire');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.structure).toEqual({ id: 'isle:structure:1', structureId: 'campfire', ownerPlayerId: 'p1', tile: { tx: 1, ty: 1 }, rotation: 0 });
    expect(r.structure).not.toHaveProperty('storage');
    expect(r.sim.nextSerial).toBe(2);
    expect(r.sim.structures['isle:structure:1']).toBe(r.structure);
    expect(r.sim.players.p1).toBe(r.player);
    expect(countItem(r.player.inventory, 'campfire_kit')).toBe(1);
    expect(countItem(sim.players.p1!.inventory, 'campfire_kit')).toBe(2);
    expect(sim.structures).toEqual({});
  });

  it('gives storage structures empty storage slots', () => {
    const r = place(makeSim(makePlayer([{ itemId: 'storage_box_kit', quantity: 1 }])), 'storage_box');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.structure.storage).toEqual([null, null, null, null]);
  });

  it('rejects unknown structures and missing kits', () => {
    const sim = makeSim(makePlayer());
    expect(place(sim, 'raft_dock')).toEqual({ ok: false, reason: 'INVALID_TARGET' });
    expect(place(sim, 'campfire')).toEqual({ ok: false, reason: 'INSUFFICIENT_INGREDIENTS' });
    expect(place(makeSim(makePlayer([{ itemId: 'campfire_kit', quantity: 1 }])), 'campfire', { tx: 20, ty: 20 })).toEqual({ ok: false, reason: 'OUT_OF_RANGE' });
  });

  it('blocks a second placement on occupied tiles', () => {
    const first = place(makeSim(makePlayer([{ itemId: 'campfire_kit', quantity: 1 }, { itemId: 'storage_box_kit', quantity: 1 }])), 'campfire');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const occupied = structureOccupies(first.sim, content);
    expect(occupied(2, 2)).toBe(true);
    expect(occupied(3, 2)).toBe(false);
    expect(place(first.sim, 'storage_box', { tx: 2, ty: 2 })).toEqual({ ok: false, reason: 'INVALID_PLACEMENT' });
    const second = place(first.sim, 'storage_box', { tx: 1, ty: 0 });
    expect(second.ok).toBe(true);
    if (second.ok) expect(second.structure.id).toBe('isle:structure:2');
  });
});

describe('structure queries', () => {
  const withFire = (): IslandSim => {
    const r = place(makeSim(makePlayer([{ itemId: 'campfire_kit', quantity: 1 }])), 'campfire', { tx: 0, ty: 0 });
    if (!r.ok) throw new Error(r.reason);
    return r.sim;
  };

  it('stationsInReach always has hand and adds nearby stations', () => {
    const sim = withFire();
    expect([...stationsInReach(sim, content, { x: 40, y: 40 }, RANGE)].sort()).toEqual(['campfire', 'hand']);
    expect([...stationsInReach(sim, content, { x: 400, y: 400 }, RANGE)]).toEqual(['hand']);
  });

  it('nearestStructure respects range and predicate', () => {
    const sim = withFire();
    const near = nearestStructure(sim, content, { x: 32, y: 32 }, RANGE);
    expect(near?.info.id).toBe('campfire');
    expect(near?.distance).toBe(0);
    expect(nearestStructure(sim, content, { x: 32, y: 32 }, RANGE, (_s, info) => info.functions.includes('storage'))).toBeNull();
    expect(nearestStructure(sim, content, { x: 500, y: 32 }, RANGE)).toBeNull();
  });

  it('lightAt is full inside half the radius and falls off linearly', () => {
    const sim = withFire();
    const c = tileCenter(0.5, 0.5);
    expect(c).toEqual({ x: 32, y: 32 });
    expect(lightAt(sim, content, c)).toBe(1);
    expect(lightAt(sim, content, { x: c.x + 80, y: c.y })).toBe(1);
    expect(lightAt(sim, content, { x: c.x + 120, y: c.y })).toBeCloseTo(0.5);
    expect(lightAt(sim, content, { x: c.x + 160, y: c.y })).toBe(0);
    expect(lightAt(makeSim(makePlayer()), content, c)).toBe(0);
  });
});

describe('moveBetweenPlayerAndStorage', () => {
  const box: StructureState = { id: 'isle:structure:9', structureId: 'storage_box', ownerPlayerId: 'p1', tile: { tx: 1, ty: 1 }, rotation: 0, storage: [null, { itemId: 'rope', quantity: 2 }, null, null] };
  const player = (): SimPlayer => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 5 }]);
    return { ...p, inventory: { ...p.inventory, hotbar: [0, null, null] } };
  };

  it('moves inventory to storage and clears the hotbar reference', () => {
    const r = moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'inventory', slot: 0 }, to: { kind: 'storage', slot: 2 }, content });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.structure.storage?.[2]).toEqual({ itemId: 'plant_fiber', quantity: 5 });
    expect(r.player.inventory.slots[0]).toBeNull();
    expect(r.player.inventory.hotbar).toEqual([null, null, null]);
  });

  it('moves storage to inventory', () => {
    const r = moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'storage', slot: 1 }, to: { kind: 'inventory', slot: 3 }, content });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.player.inventory.slots[3]).toEqual({ itemId: 'rope', quantity: 2 });
    expect(r.structure.storage?.[1]).toBeNull();
    expect(box.storage?.[1]).toEqual({ itemId: 'rope', quantity: 2 });
  });

  it('swaps occupied slots across containers and keeps the hotbar pointing at the slot', () => {
    const r = moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'storage', slot: 1 }, to: { kind: 'inventory', slot: 0 }, content });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.player.inventory.slots[0]).toEqual({ itemId: 'rope', quantity: 2 });
    expect(r.structure.storage?.[1]).toEqual({ itemId: 'plant_fiber', quantity: 5 });
    expect(r.player.inventory.hotbar).toEqual([0, null, null]);
  });

  it('handles same-container moves and rejects bad targets', () => {
    const inv = moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'inventory', slot: 0 }, to: { kind: 'inventory', slot: 4 }, content });
    expect(inv.ok).toBe(true);
    if (inv.ok) expect(inv.player.inventory.hotbar).toEqual([4, null, null]);
    const store = moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'storage', slot: 1 }, to: { kind: 'storage', slot: 0 }, content });
    expect(store.ok).toBe(true);
    if (store.ok) expect(store.structure.storage).toEqual([{ itemId: 'rope', quantity: 2 }, null, null, null]);
    expect(moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'storage', slot: 4 }, to: { kind: 'inventory', slot: 0 }, content })).toEqual({ ok: false });
    expect(moveBetweenPlayerAndStorage({ player: player(), structure: box, from: { kind: 'storage', slot: 0 }, to: { kind: 'inventory', slot: 0 }, content })).toEqual({ ok: false });
    expect(moveBetweenPlayerAndStorage({ player: player(), structure: { ...box, storage: undefined }, from: { kind: 'inventory', slot: 0 }, to: { kind: 'storage', slot: 0 }, content })).toEqual({ ok: false });
  });
});
