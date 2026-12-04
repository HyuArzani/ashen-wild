import { HAZARD_BY_ID, ISLAND_TEMPLATE_BY_ID, type HazardId, type IslandTemplateId } from '@ashen/game-data';

/**
 * Travel panel data from the world's island plan (M13, 02 §19): the real
 * names in order, the locked final island withheld (and not named), and a
 * count of what is still uncharted. Pure, so the gate rules are unit tested.
 */

export interface PlanEntry {
  islandId: string;
  templateId: IslandTemplateId;
}

export interface TravelDestination {
  islandId: string;
  name: string;
  /** 1-based position in the plan. */
  ordinal: number;
  total: number;
  /** Names of the hazards this island has, from its template. */
  hazards: string[];
}

export interface TravelOptions {
  destinations: TravelDestination[];
  /** Plan islands that are neither here nor sailable yet (the final island while its dock is locked). Never named. */
  unchartedCount: number;
}

export function hazardNames(templateId: IslandTemplateId): string[] {
  return (ISLAND_TEMPLATE_BY_ID[templateId]?.hazardIds ?? []).map((id: HazardId) => HAZARD_BY_ID[id].name);
}

export function templateNameFor(plan: readonly PlanEntry[], islandId: string, fallback: IslandTemplateId): string {
  const templateId = plan.find((p) => p.islandId === islandId)?.templateId ?? fallback;
  return ISLAND_TEMPLATE_BY_ID[templateId].name;
}

export function travelOptions(plan: readonly PlanEntry[], knownIslandIds: readonly string[], currentIslandId: string): TravelOptions {
  const known = new Set(knownIslandIds);
  const destinations: TravelDestination[] = [];
  let unchartedCount = 0;
  plan.forEach((entry, i) => {
    if (entry.islandId === currentIslandId) return;
    if (!known.has(entry.islandId)) {
      unchartedCount += 1;
      return;
    }
    destinations.push({ islandId: entry.islandId, name: ISLAND_TEMPLATE_BY_ID[entry.templateId].name, ordinal: i + 1, total: plan.length, hazards: hazardNames(entry.templateId) });
  });
  return { destinations, unchartedCount };
}

/** Islands that became sailable between two known lists, in plan order. */
export function newlyKnown(before: readonly string[], after: readonly string[]): string[] {
  const had = new Set(before);
  return after.filter((id) => !had.has(id));
}
