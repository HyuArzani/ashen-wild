import { describe, expect, it } from 'vitest';
import { CATALOGUE, CATALOGUE_VERSION, CatalogueSchema, HAZARD_BY_ID, ISLAND_TEMPLATE_BY_ID, ITEM_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, validateCatalogue } from './catalogue';
import { ITEM_IDS, RECIPE_IDS } from './ids';

describe('game-data catalogue', () => {
  it('parses against its schema', () => {
    expect(CatalogueSchema.safeParse(CATALOGUE).success).toBe(true);
  });

  it('has no cross-reference or balance problems', () => {
    expect(validateCatalogue()).toEqual([]);
  });

  it('meets MVP content targets from 01_PRD §9', () => {
    expect(CATALOGUE.characters).toHaveLength(2);
    expect(CATALOGUE.islands).toHaveLength(5);
    expect(CATALOGUE.recipes.length).toBeGreaterThanOrEqual(15);
    expect(CATALOGUE.enemies.filter((e) => e.mvp)).toHaveLength(3);
    expect(CATALOGUE.pois.filter((p) => p.mvp).length).toBeGreaterThanOrEqual(3);
    expect(CATALOGUE.structures.map((s) => s.id)).toEqual(expect.arrayContaining(['campfire', 'workbench', 'storage_box']));
  });

  it('M13: every template is generatable with a biome, a lair and a self-sufficient node set', () => {
    expect(CATALOGUE_VERSION).toBeGreaterThanOrEqual(2);
    expect(CATALOGUE.islands.map((i) => i.biome)).toEqual(['temperate', 'woodland', 'swamp', 'frost', 'volcanic']);
    for (const island of CATALOGUE.islands) {
      expect(island.poiIds).toContain('boss_lair');
      expect(island.poiIds).toContain('waystone');
      expect(island.poiIds.includes('final_gate')).toBe(island.id === 'frostglass_isle' || island.id === 'cinder_isle');
      expect(island.enemyIds.some((id) => id !== 'hollow_sentinel')).toBe(true);
      expect(island.guaranteedNodes.some((g) => g.nodeId === 'young_tree')).toBe(true);
    }
    const pressure = CATALOGUE.islands.map((i) => i.enemyPressure);
    expect([...pressure].sort((a, b) => a - b)).toEqual(pressure);
    expect(ISLAND_TEMPLATE_BY_ID.murkmire_isle.hazardIds).toEqual(['poison_pool']);
    expect(ISLAND_TEMPLATE_BY_ID.frostglass_isle.hazardIds).toEqual(['cold']);
    expect(ISLAND_TEMPLATE_BY_ID.cinder_isle.hazardIds).toEqual(['heat_vent']);
  });

  it('M13: biome nodes yield their resources and ore-like nodes need a tier 2 pickaxe', () => {
    const yields: Record<string, string> = { reed_bed: 'reed', bog_iron_deposit: 'bog_iron', mushroom_cluster: 'mushroom', frost_lichen_patch: 'frost_lichen', ice_crystal_node: 'ice_crystal', ember_ore_vein: 'ember_ore', obsidian_outcrop: 'obsidian' };
    for (const [nodeId, itemId] of Object.entries(yields)) {
      const node = RESOURCE_NODE_BY_ID[nodeId as keyof typeof RESOURCE_NODE_BY_ID];
      expect(node.yields.map((y) => y.itemId)).toEqual([itemId]);
    }
    for (const nodeId of ['bog_iron_deposit', 'ice_crystal_node', 'ember_ore_vein', 'obsidian_outcrop'] as const) {
      expect(RESOURCE_NODE_BY_ID[nodeId].requiredTool).toEqual({ kind: 'pickaxe', tier: 2 });
    }
  });

  it('M13: closes the 1.0 open questions and gives each hazard a counter', () => {
    const pick = RECIPE_BY_ID.pickaxe_reinforced;
    expect(pick.station).toBe('workbench');
    expect(pick.ingredients.some((i) => i.itemId === 'iron_ingot' || i.itemId === 'iron_ore')).toBe(false);
    expect(ITEM_BY_ID.reinforced_pickaxe.tool).toMatchObject({ kind: 'pickaxe', tier: 2 });
    expect(RECIPE_BY_ID.iron_ingot).toMatchObject({ station: 'campfire', output: { itemId: 'iron_ingot', quantity: 1 }, ingredients: [{ itemId: 'iron_ore', quantity: 2 }, { itemId: 'branch', quantity: 1 }] });
    expect(RECIPE_BY_ID.iron_ingot_bog.ingredients[0]).toEqual({ itemId: 'bog_iron', quantity: 2 });
    expect(RECIPE_BY_ID.rope_reed.output.itemId).toBe('rope');
    expect(RECIPE_BY_ID.warming_stew.station).toBe('campfire');
    expect(HAZARD_BY_ID.poison_pool).toMatchObject({ damagePerSecond: 2, counterItemId: 'herbal_tonic' });
    expect(HAZARD_BY_ID.cold).toMatchObject({ hungerDrainMultiplier: 1.5, counterItemId: 'warming_stew' });
    expect(HAZARD_BY_ID.heat_vent).toMatchObject({ damage: 12 });
    if (HAZARD_BY_ID.heat_vent.kind === 'vent') expect(HAZARD_BY_ID.heat_vent.telegraphSeconds).toBeGreaterThanOrEqual(0.8);
  });

  it('exposes lookup tables for every id', () => {
    for (const id of ITEM_IDS) expect(ITEM_BY_ID[id].id).toBe(id);
    for (const id of RECIPE_IDS) expect(RECIPE_BY_ID[id].id).toBe(id);
  });

  it('reports problems for a broken catalogue instead of throwing', () => {
    const broken = structuredClone(CATALOGUE);
    broken.items = broken.items.filter((i) => i.id !== 'rope');
    const problems = validateCatalogue(broken);
    expect(problems.some((p) => p.includes('missing definition for id rope'))).toBe(true);
  });

  it('detects a recipe whose output is not craftable from starter resources', () => {
    const broken = structuredClone(CATALOGUE);
    const axe = broken.recipes.find((r) => r.id === 'axe_primitive');
    if (!axe) throw new Error('fixture missing');
    axe.ingredients.push({ itemId: 'iron_ingot', quantity: 1 });
    expect(validateCatalogue(broken)).toContain('balance: essential recipe axe_primitive not craftable from hearth_isle guaranteed nodes');
  });
});
