import { z } from 'zod';
import { IslandIdSchema, TileCoordSchema, RotationSchema } from '@ashen/game-core';
import { EnemyIdSchema, HazardIdSchema, IslandTemplateIdSchema, PoiIdSchema, ResourceNodeIdSchema } from '@ashen/game-data';

/**
 * Generation output contracts. Everything here is reproducible from
 * (worldSeed, islandId, templateId, GENERATOR_VERSION) and is what the save
 * and protocol carry as static island metadata.
 */

/** Bump whenever generation output for a given seed changes (04 §5, §6). */
export const GENERATOR_VERSION = 3;
// 2 (M11): waystone POIs appended after all other placement from their own seed stream; v1 still regenerates (without them).
// 3 (M13): archipelago templates. Every island places a boss_lair (arena kept clear) and, when it is the world's final island, a
//   final_gate; Murkmire, Frostglass and Cinder get their node sets and placed hazards (own `hazard` stream); metadata gains
//   `isFinal`, `hazards` and `discoverableCells`; enemy zone counts scale with the template's `enemyPressure`. Islands saved at v1 or
//   v2 regenerate with the v1/v2 template (no lair, no mushroom nodes, pressure 1), so existing worlds load unchanged.

/** Independent seed streams per island (04 §5). Adding a stream never reorders existing ones. */
export const SEED_STREAMS = ['terrain', 'poi', 'resources', 'enemies', 'hazard'] as const;
export const SeedStreamSchema = z.enum(SEED_STREAMS);
export type SeedStream = z.infer<typeof SeedStreamSchema>;

/** World seed is a 32-bit unsigned integer so it round-trips through JSON and URLs. */
export const WorldSeedSchema = z.number().int().min(0).max(0xffffffff);
export type WorldSeed = z.infer<typeof WorldSeedSchema>;

export const PoiPlacementSchema = z.object({
  /** Deterministic id: `${islandId}:poi:${index}`. */
  id: z.string().min(1),
  poiId: PoiIdSchema,
  /** Top-left tile of the footprint. */
  origin: TileCoordSchema,
  rotation: RotationSchema,
  /** Tile players interact with; always passable and reachable from spawn. */
  interactTile: TileCoordSchema,
});
export type PoiPlacement = z.infer<typeof PoiPlacementSchema>;

export const EnemyZoneSchema = z.object({
  id: z.string().min(1),
  enemyId: EnemyIdSchema,
  center: TileCoordSchema,
  radiusTiles: z.number().int().min(1),
  count: z.number().int().min(1),
});
export type EnemyZone = z.infer<typeof EnemyZoneSchema>;

export const ResourcePlacementSchema = z.object({
  /** Deterministic id: `${islandId}:node:${index}`. Saves reference it for depletion state. */
  id: z.string().min(1),
  nodeId: ResourceNodeIdSchema,
  tile: TileCoordSchema,
});
export type ResourcePlacement = z.infer<typeof ResourcePlacementSchema>;

/**
 * A placed hazard disc (M13): poison pools on Murkmire, heat vents on Cinder. Ambient hazards (`cold`) are island-wide and are
 * not placed; the client reads them from the island template's `hazardIds`. Ids are `${islandId}:hazard:${index}` and are
 * the key the client derives a vent's phase from (game-core `ventPhaseAt`).
 */
export const HazardPlacementSchema = z.object({
  id: z.string().min(1),
  hazardId: HazardIdSchema,
  /** Centre tile. */
  tile: TileCoordSchema,
  radiusTiles: z.number().int().min(1),
});
export type HazardPlacement = z.infer<typeof HazardPlacementSchema>;

/** One island of a world's archipelago plan (02 §19). Island ids are positional: `island_0` .. `island_<n-1>`. */
export const IslandPlanEntrySchema = z.object({ islandId: IslandIdSchema, templateId: IslandTemplateIdSchema });
export type IslandPlanEntry = z.infer<typeof IslandPlanEntrySchema>;
/** 2 entries only for legacy (pre-M13) worlds; rolled plans have 3 to 5. */
export const IslandPlanSchema = z.array(IslandPlanEntrySchema).min(2).max(5);
export type IslandPlan = z.infer<typeof IslandPlanSchema>;

/** Static island metadata produced by generation and stored with the world. */
export const IslandMetadataSchema = z.object({
  islandId: IslandIdSchema,
  templateId: IslandTemplateIdSchema,
  generatorVersion: z.number().int().positive(),
  /** Generation attempt that passed validation; part of reproducibility. */
  attempt: z.number().int().min(0),
  widthTiles: z.number().int().positive(),
  heightTiles: z.number().int().positive(),
  spawnTile: TileCoordSchema,
  dockTiles: z.array(TileCoordSchema),
  pois: z.array(PoiPlacementSchema),
  enemyZones: z.array(EnemyZoneSchema),
  /** M13: true on the world's last island, which holds the final gate. Always set by v3 generation; absent (= false) on islands saved before M13. */
  isFinal: z.boolean().optional(),
  /** M13: placed hazard discs (pools, vents), never inside the spawn safe radius, docks, POIs or waystones. Absent (= none) on islands saved before M13. */
  hazards: z.array(HazardPlacementSchema).optional(),
  /** M13: number of 4x4-tile map cells that contain land (the "Map %" denominator). 0 or absent on islands generated before v3. */
  discoverableCells: z.number().int().min(0).optional(),
});
export type IslandMetadata = z.infer<typeof IslandMetadataSchema>;
