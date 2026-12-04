import { WORLD_GRID } from '@ashen/game-core';
import { ISLAND_TEMPLATE_BY_ID, type IslandTemplateId } from '@ashen/game-data';
import { countDiscoverableCells } from './discovery';
import { placeHazards } from './hazard-placement';
import { createOccupancy, findSpawn, placeDocks, placeEnemyZones, placePois, placeResources, placeWaystones, take, SPAWN_AREA_TILES } from './placement';
import { createRng, deriveSeed } from './rng';
import { generateTerrain, reachableFrom, type TerrainGrid } from './terrain';
import { templateForVersion } from './template-version';
import { GENERATOR_VERSION, type IslandMetadata, type ResourcePlacement, type SeedStream } from './types';
import { validateIsland } from './validate';

/** Full generation result. `terrain` is regenerated on load, never persisted. */
export interface GeneratedIsland {
  metadata: IslandMetadata;
  terrain: TerrainGrid;
  resources: ResourcePlacement[];
}

export interface GenerateIslandInput {
  worldSeed: number;
  islandId: string;
  templateId: IslandTemplateId;
  /** Defaults to GENERATOR_VERSION. Saved islands pass their own `metadata.generatorVersion` so they regenerate as they were (1, 2 or 3). */
  generatorVersion?: number;
  /** M13: this is the world's last island, so it places the final_gate POI. Ignored below generator v3. */
  isFinal?: boolean;
}

export const MAX_GENERATION_ATTEMPTS = 12;
/** v1 islands (before waystones) regenerate identically minus the waystone POIs; this is what lets old worlds load. */
export const LEGACY_GENERATOR_VERSION = 1;
/** Every generator version a save may carry (M13: v2 and v3 are both live; see templateForVersion). */
export const SUPPORTED_GENERATOR_VERSIONS: readonly number[] = [1, 2, 3];

/** Island seed and per-stream seeds (04 §5). */
export function islandSeeds(worldSeed: number, islandId: string, attempt: number): Record<SeedStream | 'island', number> {
  const island = deriveSeed(worldSeed, islandId, `attempt${attempt}`);
  return {
    island,
    terrain: deriveSeed(island, 'terrain'),
    poi: deriveSeed(island, 'poi'),
    resources: deriveSeed(island, 'resources'),
    enemies: deriveSeed(island, 'enemies'),
    hazard: deriveSeed(island, 'hazard'),
  };
}

export type GenerateResult = { ok: true; island: GeneratedIsland; rejectedAttempts: string[][] } | { ok: false; error: string; rejectedAttempts: string[][] };

/**
 * Deterministic pipeline (04 §5): terrain -> spawn -> docks -> POIs ->
 * resources -> enemy zones -> validate. A failed attempt re-rolls with the
 * attempt number salted into the island seed, so results stay reproducible.
 */
export function generateIsland(input: GenerateIslandInput): GenerateResult {
  const version = input.generatorVersion ?? GENERATOR_VERSION;
  if (!SUPPORTED_GENERATOR_VERSIONS.includes(version)) {
    return { ok: false, error: `generator version ${version} is not supported (current ${GENERATOR_VERSION})`, rejectedAttempts: [] };
  }
  const template = ISLAND_TEMPLATE_BY_ID[input.templateId];
  const rejected: string[][] = [];
  for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt += 1) {
    const island = generateAttempt(input, attempt, version);
    if (island === null) {
      rejected.push(['no valid spawn']);
      continue;
    }
    const problems = validateIsland(island);
    if (problems.length === 0) return { ok: true, island, rejectedAttempts: rejected };
    rejected.push(problems);
  }
  return { ok: false, error: `no valid ${template.id} layout after ${MAX_GENERATION_ATTEMPTS} attempts`, rejectedAttempts: rejected };
}

function generateAttempt(input: GenerateIslandInput, attempt: number, version: number): GeneratedIsland | null {
  const template = templateForVersion(input.templateId, version);
  const isFinal = version >= 3 && input.isFinal === true;
  const seeds = islandSeeds(input.worldSeed, input.islandId, attempt);
  const sizeRng = createRng(deriveSeed(seeds.island, 'size'));
  const size = roundToChunk(sizeRng.int(template.sizeTiles.min, template.sizeTiles.max));

  const terrain = generateTerrain({
    terrainSeed: seeds.terrain,
    widthTiles: size,
    heightTiles: size,
    landRadius: 0.68,
    forestAmount: template.id === 'hearth_isle' ? 0.3 : 0.5,
    rockAmount: 0.08,
  });

  const spawn = findSpawn(terrain);
  if (spawn === null) return null;
  const reach = reachableFrom(terrain, spawn);
  const occupancy = createOccupancy(terrain);
  const half = Math.floor(SPAWN_AREA_TILES / 2);
  take(occupancy, spawn.tx - half, spawn.ty - half, SPAWN_AREA_TILES, SPAWN_AREA_TILES);

  const poiRng = createRng(seeds.poi);
  const docks = placeDocks(terrain, poiRng, spawn, reach, 3, Math.floor(size / 4));
  for (const d of docks) take(occupancy, d.tx - 1, d.ty - 1, 3, 3);
  const pois = placePois({ islandId: input.islandId, template, spawn, reach, occupancy, rng: poiRng, docks, isFinal });

  const resources = placeResources({ islandId: input.islandId, template, spawn, reach, occupancy, rng: createRng(seeds.resources) });
  const enemyZones = placeEnemyZones({ islandId: input.islandId, template, spawn, reach, occupancy, rng: createRng(seeds.enemies), pois });
  // waystones last, from their own stream: nothing above moves when they are added (v2, M11)
  const waystones =
    version >= 2
      ? placeWaystones({ islandId: input.islandId, spawn, docks, reach, occupancy, rng: createRng(deriveSeed(seeds.island, 'waystone')), existing: pois, sizeTiles: size })
      : [];
  // v3: hazards last, from their own stream, so they only fill ground nothing else uses
  const hazards = version >= 3 ? placeHazards({ islandId: input.islandId, template, spawn, docks, pois: [...pois, ...waystones], occupancy, rng: createRng(seeds.hazard) }) : [];

  return {
    metadata: {
      islandId: input.islandId,
      templateId: input.templateId,
      generatorVersion: version,
      attempt,
      widthTiles: size,
      heightTiles: size,
      spawnTile: spawn,
      dockTiles: docks,
      pois: [...pois, ...waystones],
      enemyZones,
      isFinal,
      hazards,
      discoverableCells: version >= 3 ? countDiscoverableCells(terrain) : 0,
    },
    terrain,
    resources,
  };
}

function roundToChunk(n: number): number {
  const c = WORLD_GRID.chunkSizeTiles;
  return Math.max(c * 2, Math.round(n / c) * c);
}
