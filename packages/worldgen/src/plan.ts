import { ISLAND_TEMPLATE_BY_ID, type IslandTemplateId, type ThreatLevelValue } from '@ashen/game-data';
import { createRng, deriveSeed } from './rng';
import type { IslandPlan } from './types';

/**
 * The archipelago plan (02_GDD §19), rolled once per world from its seed and then stored in the save.
 *
 * It uses its own seed stream (`deriveSeed(worldSeed, 'archipelago')`), never an island's, so adding or changing it can never
 * disturb an island's terrain, POIs, resources or enemies.
 *
 *  1. Island count 3, 4 or 5 with weights 40 / 40 / 20.
 *  2. island_0 is Hearth Isle. The last island is the final island: Cinder or Frostglass (50 / 50).
 *  3. The middle islands are drawn without repeats from Greenveil, Murkmire, Frostglass and Cinder (minus the final island) and
 *     sorted by rising threat. The final island stays last even when a middle island has the higher threat: a 5-island world with
 *     a Frostglass final necessarily has Cinder in the middle.
 */

export const ISLAND_COUNT_WEIGHTS: readonly { count: 3 | 4 | 5; weight: number }[] = [
  { count: 3, weight: 40 },
  { count: 4, weight: 40 },
  { count: 5, weight: 20 },
];
export const FINAL_ISLAND_CANDIDATES: readonly IslandTemplateId[] = ['frostglass_isle', 'cinder_isle'];
const MIDDLE_POOL: readonly IslandTemplateId[] = ['greenveil_isle', 'murkmire_isle', 'frostglass_isle', 'cinder_isle'];
const THREAT_RANK: Readonly<Record<ThreatLevelValue, number>> = { low: 0, low_medium: 1, medium: 2, medium_high: 3, high: 4 };

/** The plan every world created before M13 implicitly had; `startTemplateId` of its first island still wins when a save names it. */
export const LEGACY_ISLAND_PLAN: IslandPlan = [
  { islandId: 'island_0', templateId: 'hearth_isle' },
  { islandId: 'island_1', templateId: 'greenveil_isle' },
];

export function rollIslandPlan(worldSeed: number): IslandPlan {
  const rng = createRng(deriveSeed(worldSeed, 'archipelago'));
  const total = ISLAND_COUNT_WEIGHTS.reduce((n, w) => n + w.weight, 0);
  let roll = rng.next() * total;
  let count: 3 | 4 | 5 = 3;
  for (const w of ISLAND_COUNT_WEIGHTS) {
    count = w.count;
    if (roll < w.weight) break;
    roll -= w.weight;
  }
  const final = rng.pick(FINAL_ISLAND_CANDIDATES) ?? 'cinder_isle';
  const middle = rng
    .shuffle(MIDDLE_POOL.filter((t) => t !== final))
    .slice(0, count - 2)
    .sort((a, b) => THREAT_RANK[ISLAND_TEMPLATE_BY_ID[a].threat] - THREAT_RANK[ISLAND_TEMPLATE_BY_ID[b].threat]);
  const templates: IslandTemplateId[] = ['hearth_isle', ...middle, final];
  return templates.map((templateId, i) => ({ islandId: `island_${i}`, templateId }));
}

/** Island count of a world, for `worlds.island_count` (the directory stores it at creation so it never parses a save). */
export const islandCountFor = (worldSeed: number): number => rollIslandPlan(worldSeed).length;
