import { describe, expect, it } from 'vitest';
import { CATALOGUE, CatalogueSchema, ITEM_BY_ID, RECIPE_BY_ID, validateCatalogue } from './catalogue';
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
    expect(CATALOGUE.islands.filter((i) => i.mvp)).toHaveLength(2);
    expect(CATALOGUE.recipes.length).toBeGreaterThanOrEqual(15);
    expect(CATALOGUE.enemies.filter((e) => e.mvp)).toHaveLength(3);
    expect(CATALOGUE.pois.filter((p) => p.mvp).length).toBeGreaterThanOrEqual(3);
    expect(CATALOGUE.structures.map((s) => s.id)).toEqual(expect.arrayContaining(['campfire', 'workbench', 'storage_box']));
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
