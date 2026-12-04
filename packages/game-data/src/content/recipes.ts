import type { RecipeDefinition } from '../schemas';

type Ing = RecipeDefinition['ingredients'][number];
const i = (itemId: Ing['itemId'], quantity: number): Ing => ({ itemId, quantity });

/** 05_GAME_DATA §4. craftTimeSeconds values are ASSUMPTIONS. */
export const RECIPES: readonly RecipeDefinition[] = [
  { id: 'rope_basic', output: i('rope', 1), ingredients: [i('plant_fiber', 3)], station: 'hand', unlock: { kind: 'default' }, craftTimeSeconds: 1 },
  { id: 'axe_primitive', output: i('primitive_axe', 1), ingredients: [i('branch', 2), i('flint', 2), i('plant_fiber', 2)], station: 'hand', unlock: { kind: 'default' }, craftTimeSeconds: 2 },
  { id: 'pickaxe_stone', output: i('stone_pickaxe', 1), ingredients: [i('branch', 2), i('flint', 3), i('plant_fiber', 2)], station: 'hand', unlock: { kind: 'default' }, craftTimeSeconds: 2 },
  { id: 'knife_field', output: i('field_knife', 1), ingredients: [i('branch', 1), i('flint', 2), i('rope', 1)], station: 'hand', unlock: { kind: 'default' }, craftTimeSeconds: 2 },
  { id: 'club_wood', output: i('wooden_club', 1), ingredients: [i('branch', 4), i('rope', 1)], station: 'hand', unlock: { kind: 'default' }, craftTimeSeconds: 2 },
  { id: 'campfire', output: i('campfire_kit', 1), ingredients: [i('branch', 4), i('stone', 2)], station: 'hand', unlock: { kind: 'default' }, craftTimeSeconds: 2 },
  { id: 'workbench', output: i('workbench_kit', 1), ingredients: [i('wood_log', 8), i('stone', 4), i('rope', 2)], station: 'hand', unlock: { kind: 'milestone', milestoneId: 'first_gather' }, craftTimeSeconds: 3 },
  { id: 'storage_box', output: i('storage_box_kit', 1), ingredients: [i('wood_log', 6), i('rope', 2)], station: 'workbench', unlock: { kind: 'milestone', milestoneId: 'workbench_built' }, craftTimeSeconds: 3 },
  { id: 'raft', output: i('raft_kit', 1), ingredients: [i('wood_log', 12), i('plant_fiber', 6), i('rope', 4)], station: 'workbench', unlock: { kind: 'poi_discovered', poiId: 'shipwreck' }, craftTimeSeconds: 5 },
  { id: 'padded_vest', output: i('padded_vest', 1), ingredients: [i('plant_fiber', 6), i('rope', 2), i('raw_meat', 2)], station: 'workbench', unlock: { kind: 'default' }, craftTimeSeconds: 3 },
  { id: 'reinforced_axe', output: i('reinforced_axe', 1), ingredients: [i('iron_ingot', 2), i('primitive_axe', 1), i('rope', 3)], station: 'workbench', unlock: { kind: 'item_discovered', itemId: 'iron_ore' }, craftTimeSeconds: 4 },
  { id: 'cooked_meat', output: i('cooked_meat', 1), ingredients: [i('raw_meat', 1)], station: 'campfire', unlock: { kind: 'default' }, craftTimeSeconds: 3 },
  { id: 'herbal_tonic', output: i('herbal_tonic', 1), ingredients: [i('herb', 2), i('berry', 1)], station: 'workbench', unlock: { kind: 'poi_discovered', poiId: 'overgrown_shrine' }, craftTimeSeconds: 2 },
  { id: 'reinforced_club', output: i('reinforced_club', 1), ingredients: [i('wood_log', 2), i('flint', 2), i('rope', 1)], station: 'workbench', unlock: { kind: 'milestone', milestoneId: 'workbench_built' }, craftTimeSeconds: 3 },
  { id: 'boat_repair_kit', output: i('boat_repair_kit', 1), ingredients: [i('wood_log', 3), i('rope', 2)], station: 'workbench', unlock: { kind: 'milestone', milestoneId: 'raft_built' }, craftTimeSeconds: 2 },
  // M13: closes the 1.0 open questions (05 §4) and adds the biome recipes. Quantities and times are ASSUMPTIONS.
  { id: 'pickaxe_reinforced', output: i('reinforced_pickaxe', 1), ingredients: [i('wood_log', 4), i('stone', 4), i('rope', 2), i('stone_pickaxe', 1)], station: 'workbench', unlock: { kind: 'milestone', milestoneId: 'workbench_built' }, craftTimeSeconds: 4 },
  { id: 'iron_ingot', output: i('iron_ingot', 1), ingredients: [i('iron_ore', 2), i('branch', 1)], station: 'campfire', unlock: { kind: 'item_discovered', itemId: 'iron_ore' }, craftTimeSeconds: 4 },
  { id: 'iron_ingot_bog', output: i('iron_ingot', 1), ingredients: [i('bog_iron', 2), i('branch', 1)], station: 'campfire', unlock: { kind: 'item_discovered', itemId: 'bog_iron' }, craftTimeSeconds: 4 },
  { id: 'rope_reed', output: i('rope', 1), ingredients: [i('reed', 3)], station: 'hand', unlock: { kind: 'item_discovered', itemId: 'reed' }, craftTimeSeconds: 1 },
  { id: 'warming_stew', output: i('warming_stew', 1), ingredients: [i('frost_lichen', 3), i('branch', 1)], station: 'campfire', unlock: { kind: 'item_discovered', itemId: 'frost_lichen' }, craftTimeSeconds: 3 },
];
