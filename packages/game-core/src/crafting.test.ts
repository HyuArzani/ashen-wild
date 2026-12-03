import { describe, expect, it } from 'vitest';
import { availableRecipes, craft, discoverItems, isRecipeUnlocked, newlyUnlockedRecipes } from './crafting';
import { addItems, countItem, createInventory } from './inventory';
import type { ItemInfo } from './items';
import type { ItemStack } from './state';
import type { RecipeInfo, SimContent } from './sim/content';
import type { SimPlayer } from './sim/state';

const items: Record<string, ItemInfo> = {
  plant_fiber: { id: 'plant_fiber', stackSize: 40, bound: false },
  rope: { id: 'rope', stackSize: 20, bound: false },
  wood_log: { id: 'wood_log', stackSize: 30, bound: false },
  campfire_kit: { id: 'campfire_kit', stackSize: 5, placesStructure: 'campfire', bound: false },
};

const ropeRecipe: RecipeInfo = {
  id: 'rope_basic',
  output: { itemId: 'rope', quantity: 1 },
  ingredients: [{ itemId: 'plant_fiber', quantity: 3 }],
  station: 'hand',
  unlock: { kind: 'default' },
  craftTimeSeconds: 1,
};
const campfireRecipe: RecipeInfo = {
  id: 'campfire',
  output: { itemId: 'campfire_kit', quantity: 1 },
  ingredients: [
    { itemId: 'wood_log', quantity: 4 },
    { itemId: 'rope', quantity: 1 },
  ],
  station: 'hand',
  unlock: { kind: 'milestone', milestoneId: 'first_gather' },
  craftTimeSeconds: 2,
};
const recipes = [ropeRecipe, campfireRecipe];

const content: SimContent = {
  item: (id) => items[id],
  node: () => undefined,
  recipe: (id) => recipes.find((r) => r.id === id),
  recipes: () => recipes,
  structure: () => undefined,
  enemy: () => undefined,
  character: () => undefined,
  milestone: () => undefined,
  skill: () => undefined,
};

function makePlayer(stacks: readonly ItemStack[] = [], slots = 10, overrides: Partial<SimPlayer> = {}): SimPlayer {
  const inventory = addItems(createInventory(slots, 3), stacks, (id) => items[id]).inventory;
  return {
    id: 'p1',
    userId: 'u1',
    characterId: 'forager',
    displayName: 'Ash',
    islandId: 'isle',
    position: { x: 48, y: 48 },
    facing: 's',
    vitals: { health: 100, hunger: 100, stamina: 100 },
    lifeState: 'alive',
    inventory,
    equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [],
    unlockedSkillIds: [],
    skillPoints: 0,
    respawnPoint: { islandId: 'isle', position: { x: 48, y: 48 } },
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
    ...overrides,
  };
}

const hand = new Set(['hand']);

describe('recipe unlocks', () => {
  it('default recipes are always unlocked; milestone recipes need the milestone or an explicit unlock', () => {
    const p = makePlayer();
    expect(isRecipeUnlocked(ropeRecipe, p)).toBe(true);
    expect(isRecipeUnlocked(campfireRecipe, p)).toBe(false);
    expect(isRecipeUnlocked(campfireRecipe, { ...p, milestoneIds: ['first_gather'] })).toBe(true);
    expect(isRecipeUnlocked(campfireRecipe, { ...p, unlockedRecipeIds: ['campfire'] })).toBe(true);
  });

  it('checks poi and item discovery unlocks', () => {
    const p = makePlayer();
    const poi: RecipeInfo = { ...ropeRecipe, id: 'raft', unlock: { kind: 'poi_discovered', poiId: 'shoreline' } };
    const item: RecipeInfo = { ...ropeRecipe, id: 'reinforced_axe', unlock: { kind: 'item_discovered', itemId: 'iron_ore' } };
    expect(isRecipeUnlocked(poi, p)).toBe(false);
    expect(isRecipeUnlocked(poi, { ...p, discoveredPoiIds: ['shoreline'] })).toBe(true);
    expect(isRecipeUnlocked(item, p)).toBe(false);
    expect(isRecipeUnlocked(item, { ...p, discoveredItemIds: ['iron_ore'] })).toBe(true);
  });

  it('reports recipes that became unlocked between two player states', () => {
    const before = makePlayer();
    const after = { ...before, milestoneIds: ['first_gather'] };
    expect(newlyUnlockedRecipes(content, before, after).map((r) => r.id)).toEqual(['campfire']);
    expect(newlyUnlockedRecipes(content, after, after)).toEqual([]);
  });

  it('discoverItems adds only unseen ids and keeps the reference when nothing is new', () => {
    const p = makePlayer([], 10, { discoveredItemIds: ['rope'] });
    expect(discoverItems(p, ['rope'])).toBe(p);
    expect(discoverItems(p, ['rope', 'wood_log', 'wood_log']).discoveredItemIds).toEqual(['rope', 'wood_log']);
  });
});

describe('craft', () => {
  it('rejects a locked recipe', () => {
    const p = makePlayer([
      { itemId: 'wood_log', quantity: 4 },
      { itemId: 'rope', quantity: 1 },
    ]);
    expect(craft(p, campfireRecipe, hand, content)).toEqual({ ok: false, reason: 'RECIPE_LOCKED' });
  });

  it('rejects the wrong station', () => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 3 }]);
    const atFire: RecipeInfo = { ...ropeRecipe, station: 'campfire' };
    expect(craft(p, atFire, hand, content)).toEqual({ ok: false, reason: 'WRONG_STATION' });
    expect(craft(p, atFire, new Set(['hand', 'campfire']), content).ok).toBe(true);
  });

  it('consumes nothing when ingredients are insufficient (scenario 6)', () => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 2 }]);
    const snapshot = structuredClone(p);
    expect(craft(p, ropeRecipe, hand, content)).toEqual({ ok: false, reason: 'INSUFFICIENT_INGREDIENTS' });
    expect(p).toEqual(snapshot);
    expect(countItem(p.inventory, 'plant_fiber')).toBe(2);
  });

  it('consumes nothing when the output cannot be granted', () => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 40 }], 1);
    const snapshot = structuredClone(p);
    expect(craft(p, ropeRecipe, hand, content)).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect(p).toEqual(snapshot);
  });

  it('removes ingredients, grants the output and discovers the item', () => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 5 }]);
    const r = craft(p, ropeRecipe, hand, content);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.output).toEqual({ itemId: 'rope', quantity: 1 });
    expect(countItem(r.player.inventory, 'plant_fiber')).toBe(2);
    expect(countItem(r.player.inventory, 'rope')).toBe(1);
    expect(r.player.discoveredItemIds).toEqual(['rope']);
    expect(r.player).not.toBe(p);
    expect(countItem(p.inventory, 'plant_fiber')).toBe(5);
  });

  it('can use the freed slot for the output', () => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 3 }], 1);
    const r = craft(p, ropeRecipe, hand, content);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.player.inventory.slots).toEqual([{ itemId: 'rope', quantity: 1 }]);
  });
});

describe('availableRecipes', () => {
  it('reports unlock, station and missing quantities per recipe', () => {
    const p = makePlayer([{ itemId: 'plant_fiber', quantity: 1 }]);
    const [rope, fire] = availableRecipes(content, p, hand);
    expect(rope).toEqual({ recipe: ropeRecipe, unlocked: true, stationAvailable: true, craftable: false, missing: [{ itemId: 'plant_fiber', quantity: 2 }] });
    expect(fire).toEqual({
      recipe: campfireRecipe,
      unlocked: false,
      stationAvailable: true,
      craftable: false,
      missing: [
        { itemId: 'wood_log', quantity: 4 },
        { itemId: 'rope', quantity: 1 },
      ],
    });
  });

  it('is craftable only when everything is satisfied and the output fits', () => {
    const ready = makePlayer([{ itemId: 'plant_fiber', quantity: 3 }]);
    expect(availableRecipes(content, ready, hand)[0]?.craftable).toBe(true);
    expect(availableRecipes(content, ready, new Set<string>())[0]?.craftable).toBe(false);
    const full = makePlayer([{ itemId: 'plant_fiber', quantity: 40 }], 1);
    const [rope] = availableRecipes(content, full, hand);
    expect(rope?.missing).toEqual([]);
    expect(rope?.craftable).toBe(false);
  });
});
