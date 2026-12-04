import { ISLAND_TEMPLATE_BY_ID, type IslandTemplate, type IslandTemplateId, type PoiId, type ResourceNodeId } from '@ashen/game-data';

/**
 * The template a given generator version must use. Islands saved at generator v1 or v2 regenerate from the seed on load, so they
 * must see the template as it was then: none of the M13 additions (lair, final gate, mushroom nodes, density scale, enemy
 * pressure, hazards). v3 and later use the catalogue as is.
 */
export const LAIR_GENERATOR_VERSION = 3;

const M13_NODES: readonly ResourceNodeId[] = ['mushroom_cluster', 'reed_bed', 'bog_iron_deposit', 'frost_lichen_patch', 'ice_crystal_node', 'ember_ore_vein', 'obsidian_outcrop'];
const M13_POIS: readonly PoiId[] = ['boss_lair', 'final_gate'];

export function templateForVersion(templateId: IslandTemplateId, generatorVersion: number): IslandTemplate {
  const template = ISLAND_TEMPLATE_BY_ID[templateId];
  if (generatorVersion >= LAIR_GENERATOR_VERSION) return template;
  return {
    ...template,
    resourceNodeIds: template.resourceNodeIds.filter((n) => !M13_NODES.includes(n)),
    guaranteedNodes: template.guaranteedNodes.filter((g) => !M13_NODES.includes(g.nodeId)),
    poiIds: template.poiIds.filter((p) => !M13_POIS.includes(p)),
    enemyPressure: 1,
    hazardIds: [],
    nodeDensityScale: undefined,
  };
}
