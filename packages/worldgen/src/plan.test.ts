import { describe, expect, it } from 'vitest';
import { ISLAND_TEMPLATE_BY_ID, type IslandTemplateId } from '@ashen/game-data';
import { FINAL_ISLAND_CANDIDATES, ISLAND_COUNT_WEIGHTS, LEGACY_ISLAND_PLAN, islandCountFor, rollIslandPlan } from './plan';
import { IslandPlanSchema } from './types';

const SEEDS = Array.from({ length: 2000 }, (_, i) => i * 104729 + 7);
const RANK = { low: 0, low_medium: 1, medium: 2, medium_high: 3, high: 4 } as const;

describe('rollIslandPlan (02 §19)', () => {
  it('the same seed gives the same plan, and it parses against the plan schema', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      expect(rollIslandPlan(seed)).toEqual(rollIslandPlan(seed));
      expect(IslandPlanSchema.safeParse(rollIslandPlan(seed)).success).toBe(true);
    }
  });

  it('every plan satisfies the 02 §19 constraints', () => {
    for (const seed of SEEDS) {
      const plan = rollIslandPlan(seed);
      const templates = plan.map((p) => p.templateId);
      expect(plan.length, `seed ${seed}`).toBeGreaterThanOrEqual(3);
      expect(plan.length).toBeLessThanOrEqual(5);
      expect(plan.map((p) => p.islandId)).toEqual(plan.map((_, i) => `island_${i}`));
      expect(templates[0]).toBe('hearth_isle');
      const final = templates[templates.length - 1] as IslandTemplateId;
      expect(FINAL_ISLAND_CANDIDATES).toContain(final);
      expect(new Set(templates).size, `no repeats, seed ${seed}`).toBe(templates.length);
      // the middle islands rise in threat; the final island is last whatever its threat
      const middle = templates.slice(1, -1);
      const ranks = middle.map((t) => RANK[ISLAND_TEMPLATE_BY_ID[t as IslandTemplateId].threat]);
      expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
      expect(middle).not.toContain(final);
      expect(middle).not.toContain('hearth_isle');
    }
  });

  it('a 5-island world with a Frostglass final necessarily has Cinder in the middle', () => {
    const five = SEEDS.map((s) => rollIslandPlan(s)).filter((p) => p.length === 5);
    expect(five.length).toBeGreaterThan(0);
    for (const plan of five) {
      const templates = plan.map((p) => p.templateId);
      if (templates[4] === 'frostglass_isle') expect(templates.slice(1, 4)).toEqual(['greenveil_isle', 'murkmire_isle', 'cinder_isle']);
      else expect(templates.slice(1, 4)).toEqual(['greenveil_isle', 'murkmire_isle', 'frostglass_isle']);
    }
  });

  it('island count follows the 40 / 40 / 20 weights and both finals occur', () => {
    const counts = new Map<number, number>();
    for (const s of SEEDS) counts.set(islandCountFor(s), (counts.get(islandCountFor(s)) ?? 0) + 1);
    for (const w of ISLAND_COUNT_WEIGHTS) {
      const share = (counts.get(w.count) ?? 0) / SEEDS.length;
      expect(Math.abs(share - w.weight / 100), `count ${w.count}`).toBeLessThan(0.05);
    }
    const finals = new Set(SEEDS.map((s) => rollIslandPlan(s).at(-1)?.templateId));
    expect(finals).toEqual(new Set(FINAL_ISLAND_CANDIDATES));
  });

  it('the legacy plan is the two-island Hearth then Greenveil plan', () => {
    expect(LEGACY_ISLAND_PLAN).toEqual([
      { islandId: 'island_0', templateId: 'hearth_isle' },
      { islandId: 'island_1', templateId: 'greenveil_isle' },
    ]);
  });
});
