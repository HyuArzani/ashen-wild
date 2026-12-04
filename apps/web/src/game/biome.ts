import { HAZARD_BY_ID, ISLAND_TEMPLATE_BY_ID, type HazardId, type IslandBiome, type IslandTemplateId, type ResourceNodeId } from '@ashen/game-data';

/**
 * Biome art selection (03 §4, M13). The six terrain tile classes and their
 * collision never change; only the ground set and the tree skin do.
 * Temperate and woodland keep the Hearth/Greenveil set, so nothing about the
 * existing islands moves. Pure: no Phaser, unit-tested.
 */

export const GROUND_SETS = ['base', 'murk', 'frost', 'cinder'] as const;
export type GroundSet = (typeof GROUND_SETS)[number];

export const GROUND_SET_BY_BIOME: Readonly<Record<IslandBiome, GroundSet>> = {
  temperate: 'base',
  woodland: 'base',
  swamp: 'murk',
  frost: 'frost',
  volcanic: 'cinder',
};

export const groundSetFor = (biome: IslandBiome): GroundSet => GROUND_SET_BY_BIOME[biome];

/** Ground tiles that have a per-biome variant; water and shore foam are shared by every island. */
export const BIOME_GROUND_TILES = ['grass', 'forest_floor', 'rock', 'sand'] as const;
export type BiomeGroundTile = (typeof BIOME_GROUND_TILES)[number];

export const isBiomeGroundTile = (tile: string): tile is BiomeGroundTile => (BIOME_GROUND_TILES as readonly string[]).includes(tile);

export const TREE_SKINS = ['ash', 'mangrove', 'frost_pine', 'charred'] as const;
export type TreeSkin = (typeof TREE_SKINS)[number];

export const TREE_SKIN_BY_BIOME: Readonly<Record<IslandBiome, TreeSkin>> = {
  temperate: 'ash',
  woodland: 'ash',
  swamp: 'mangrove',
  frost: 'frost_pine',
  volcanic: 'charred',
};

export const treeSkinFor = (biome: IslandBiome): TreeSkin => TREE_SKIN_BY_BIOME[biome];

/** Biome of a template; unknown templates fall back to temperate so a mismatched client never throws. */
export function biomeOfTemplate(templateId: IslandTemplateId): IslandBiome {
  return ISLAND_TEMPLATE_BY_ID[templateId]?.biome ?? 'temperate';
}

/** What a scene needs to decide which art to load for one island. */
export interface IslandArtContext {
  biome: IslandBiome;
  hazardIds: readonly HazardId[];
  nodeIds: ReadonlySet<ResourceNodeId>;
  /** Placed hazard kinds actually present on the island (a template may list a hazard the generator did not place). */
  placedHazardIds: ReadonlySet<HazardId>;
  poiIds: ReadonlySet<string>;
}

/** Scope of a manifest entry: loaded only when the island needs it. Entries without a scope always load. */
export interface AssetScope {
  groundSet?: GroundSet;
  treeSkin?: TreeSkin;
  hazard?: HazardId;
  poi?: string;
  node?: ResourceNodeId;
  /** Phase-1 guardian art: this biome's island, and the final island (echoes). */
  guardian?: IslandBiome;
  /** Own-island-only boss art: later costumes and the vent art of this biome's guardian. */
  bossBiome?: IslandBiome;
}

export function assetNeeded(scope: AssetScope | undefined, ctx: IslandArtContext): boolean {
  if (!scope) return true;
  if (scope.groundSet !== undefined && scope.groundSet !== groundSetFor(ctx.biome)) return false;
  if (scope.treeSkin !== undefined && scope.treeSkin !== treeSkinFor(ctx.biome)) return false;
  if (scope.hazard !== undefined && !ctx.placedHazardIds.has(scope.hazard)) return false;
  if (scope.poi !== undefined && !ctx.poiIds.has(scope.poi)) return false;
  if (scope.node !== undefined && !ctx.nodeIds.has(scope.node)) return false;
  if (scope.guardian !== undefined && scope.guardian !== ctx.biome && !ctx.poiIds.has('final_gate')) return false;
  if (scope.bossBiome !== undefined && scope.bossBiome !== ctx.biome) return false;
  return true;
}

/** Island-wide hazards that are not placed (today only `cold`): read from the template, never from the placement list. */
export function ambientHazards(templateId: IslandTemplateId): HazardId[] {
  return (ISLAND_TEMPLATE_BY_ID[templateId]?.hazardIds ?? []).filter((id) => HAZARD_BY_ID[id].kind === 'ambient');
}

/** The vent timing every client derives phases from, or null if the catalogue entry is not a vent. */
export function ventTiming(): { cycleSeconds: number; telegraphSeconds: number; burstSeconds: number } | null {
  const def = HAZARD_BY_ID.heat_vent;
  return def.kind === 'vent' ? { cycleSeconds: def.cycleSeconds, telegraphSeconds: def.telegraphSeconds, burstSeconds: def.burstSeconds } : null;
}

/** Structural subset of a generated island that decides which art it needs. */
export interface ArtSource {
  metadata: { templateId: IslandTemplateId; hazards?: readonly { hazardId: HazardId }[]; pois: readonly { poiId: string }[] };
  resources: readonly { nodeId: ResourceNodeId }[];
}

export function artContextFor(island: ArtSource): IslandArtContext {
  const templateId = island.metadata.templateId;
  return {
    biome: biomeOfTemplate(templateId),
    hazardIds: ISLAND_TEMPLATE_BY_ID[templateId]?.hazardIds ?? [],
    nodeIds: new Set(island.resources.map((r) => r.nodeId)),
    placedHazardIds: new Set((island.metadata.hazards ?? []).map((h) => h.hazardId)),
    poiIds: new Set(island.metadata.pois.map((p) => p.poiId)),
  };
}
