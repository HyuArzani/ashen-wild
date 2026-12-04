import { describe, expect, it } from 'vitest';
import { newlyKnown, templateNameFor, travelOptions, type PlanEntry } from './travel';

const plan: PlanEntry[] = [
  { islandId: 'island_0', templateId: 'hearth_isle' },
  { islandId: 'island_1', templateId: 'murkmire_isle' },
  { islandId: 'island_2', templateId: 'greenveil_isle' },
  { islandId: 'island_3', templateId: 'cinder_isle' },
];

describe('travelOptions', () => {
  it('lists every known island except the current one, in plan order, with real names', () => {
    const o = travelOptions(plan, ['island_0', 'island_1', 'island_2', 'island_3'], 'island_1');
    expect(o.destinations.map((d) => d.name)).toEqual(['Hearth Isle', 'Greenveil Isle', 'Cinder Isle']);
    expect(o.destinations.map((d) => d.ordinal)).toEqual([1, 3, 4]);
    expect(o.destinations.every((d) => d.total === 4)).toBe(true);
    expect(o.unchartedCount).toBe(0);
  });
  it('withholds a locked final island without naming it and counts it as uncharted', () => {
    const o = travelOptions(plan, ['island_0', 'island_1', 'island_2'], 'island_0');
    expect(o.destinations.map((d) => d.islandId)).toEqual(['island_1', 'island_2']);
    expect(JSON.stringify(o)).not.toContain('Cinder');
    expect(o.unchartedCount).toBe(1);
  });
  it('does not count the island you are standing on as uncharted', () => {
    expect(travelOptions(plan, ['island_0', 'island_1', 'island_2', 'island_3'], 'island_3').unchartedCount).toBe(0);
  });
  it('lists the hazards a template brings so players can prepare', () => {
    const o = travelOptions(plan, plan.map((p) => p.islandId), 'island_0');
    expect(o.destinations.find((d) => d.islandId === 'island_1')?.hazards).toEqual(['Poison Pool']);
    expect(o.destinations.find((d) => d.islandId === 'island_3')?.hazards).toEqual(['Heat Vent']);
    expect(o.destinations.find((d) => d.islandId === 'island_2')?.hazards).toEqual([]);
  });
  it('handles a legacy two-island world', () => {
    const legacy: PlanEntry[] = [plan[0] as PlanEntry, { islandId: 'island_1', templateId: 'greenveil_isle' }];
    expect(travelOptions(legacy, ['island_0', 'island_1'], 'island_0').destinations.map((d) => d.name)).toEqual(['Greenveil Isle']);
  });
});

describe('newlyKnown', () => {
  it('reports islands added to the known list', () => {
    expect(newlyKnown(['island_0', 'island_1'], ['island_0', 'island_1', 'island_2'])).toEqual(['island_2']);
    expect(newlyKnown(['island_0'], ['island_0'])).toEqual([]);
  });
});

describe('templateNameFor', () => {
  it('uses the plan and falls back to the given template', () => {
    expect(templateNameFor(plan, 'island_3', 'hearth_isle')).toBe('Cinder Isle');
    expect(templateNameFor(plan, 'island_9', 'hearth_isle')).toBe('Hearth Isle');
  });
});
