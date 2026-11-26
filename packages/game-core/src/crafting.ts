import { addItems, canAddAll, countItem, removeItems } from './inventory';
import type { ItemLookup } from './items';
import type { ItemStack } from './state';
import type { RecipeInfo, SimContent } from './sim/content';
import type { SimPlayer } from './sim/state';

/**
 * Crafting rules (02_GDD §9, 05 §4). Pure functions; crafting is atomic:
 * ingredients are never consumed unless the output is granted (06 scenario 6).
 */

export type RecipeUnlockState = Pick<SimPlayer, 'unlockedRecipeIds' | 'milestoneIds' | 'discoveredItemIds' | 'discoveredPoiIds'>;

export function isRecipeUnlocked(recipe: RecipeInfo, player: RecipeUnlockState): boolean {
  if (player.unlockedRecipeIds.includes(recipe.id)) return true;
  const u = recipe.unlock;
  switch (u.kind) {
    case 'default':
      return true;
    case 'milestone':
      return player.milestoneIds.includes(u.milestoneId);
    case 'poi_discovered':
      return player.discoveredPoiIds.includes(u.poiId);
    case 'item_discovered':
      return player.discoveredItemIds.includes(u.itemId);
  }
}

export interface RecipeAvailability {
  recipe: RecipeInfo;
  unlocked: boolean;
  stationAvailable: boolean;
  craftable: boolean;
  /** Ingredient shortfalls (needed minus held); empty when all are present. */
  missing: ItemStack[];
}

const lookupOf = (content: SimContent): ItemLookup => (id) => content.item(id);

/** Status of every recipe for a player. `stations` holds station ids in reach, always including 'hand'. */
export function availableRecipes(content: SimContent, player: RecipeUnlockState & Pick<SimPlayer, 'inventory'>, stations: ReadonlySet<string>): RecipeAvailability[] {
  const lookup = lookupOf(content);
  return content.recipes().map((recipe) => {
    const unlocked = isRecipeUnlocked(recipe, player);
    const stationAvailable = stations.has(recipe.station);
    const missing: ItemStack[] = [];
    for (const ing of recipe.ingredients) {
      const short = ing.quantity - countItem(player.inventory, ing.itemId);
      if (short > 0) missing.push({ itemId: ing.itemId, quantity: short });
    }
    let craftable = unlocked && stationAvailable && missing.length === 0;
    if (craftable) {
      const reduced = removeItems(player.inventory, recipe.ingredients);
      craftable = reduced !== null && canAddAll(reduced, [recipe.output], lookup);
    }
    return { recipe, unlocked, stationAvailable, craftable, missing };
  });
}

export type CraftRejectReason = 'RECIPE_LOCKED' | 'WRONG_STATION' | 'INSUFFICIENT_INGREDIENTS' | 'INVENTORY_FULL';

export type CraftResult = { ok: true; player: SimPlayer; output: ItemStack } | { ok: false; reason: CraftRejectReason };

/** Validates and performs a craft. On any rejection the player is untouched. */
export function craft(player: SimPlayer, recipe: RecipeInfo, stations: ReadonlySet<string>, content: SimContent): CraftResult {
  if (!isRecipeUnlocked(recipe, player)) return { ok: false, reason: 'RECIPE_LOCKED' };
  if (!stations.has(recipe.station)) return { ok: false, reason: 'WRONG_STATION' };
  const reduced = removeItems(player.inventory, recipe.ingredients);
  if (!reduced) return { ok: false, reason: 'INSUFFICIENT_INGREDIENTS' };
  const granted = addItems(reduced, [recipe.output], lookupOf(content));
  if (granted.rejected.length > 0) return { ok: false, reason: 'INVENTORY_FULL' };
  const next = discoverItems({ ...player, inventory: granted.inventory }, [recipe.output.itemId]);
  return { ok: true, player: next, output: { ...recipe.output } };
}

/** Records first-time item sightings. Returns the same player when nothing is new. */
export function discoverItems(player: SimPlayer, itemIds: readonly string[]): SimPlayer {
  const fresh = itemIds.filter((id, i) => !player.discoveredItemIds.includes(id) && itemIds.indexOf(id) === i);
  if (fresh.length === 0) return player;
  return { ...player, discoveredItemIds: [...player.discoveredItemIds, ...fresh] };
}

/** Recipes unlocked for `after` that were not for `before`; drives `player:recipe_unlocked`. */
export function newlyUnlockedRecipes(content: SimContent, before: SimPlayer, after: SimPlayer): RecipeInfo[] {
  return content.recipes().filter((r) => isRecipeUnlocked(r, after) && !isRecipeUnlocked(r, before));
}
