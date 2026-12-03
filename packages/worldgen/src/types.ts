import { z } from 'zod';
import { IslandIdSchema, TileCoordSchema, RotationSchema } from '@ashen/game-core';
import { EnemyIdSchema, IslandTemplateIdSchema, PoiIdSchema, ResourceNodeIdSchema } from '@ashen/game-data';

/**
 * Generation output contracts. Everything here is reproducible from
 * (worldSeed, islandId, templateId, GENERATOR_VERSION) and is what the save
 * and protocol carry as static island metadata.
 */

/** Bump whenever generation output for a given seed changes (04 §5, §6). */
export const GENERATOR_VERSION = 2;
// 2 (M11): waystone POIs appended after all other placement from their own seed stream; v1 still regenerates (without them).

/** Independent seed streams per island (04 §5). Adding a stream never reorders existing ones. */
export const SEED_STREAMS = ['terrain', 'poi', 'resources', 'enemies'] as const;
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
});
export type IslandMetadata = z.infer<typeof IslandMetadataSchema>;
