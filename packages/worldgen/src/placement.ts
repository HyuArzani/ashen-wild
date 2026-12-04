import type { TileCoord } from '@ashen/game-core';
import { ENEMY_BY_ID, POI_BY_ID, type EnemyId, type IslandTemplate, type PoiId, type ResourceNodeId } from '@ashen/game-data';
import type { Rng } from './rng';
import { isBuildable, isPassable, nearTerrain, reachableFrom, terrainAt, type TerrainGrid, type TerrainTile } from './terrain';
import type { EnemyZone, PoiPlacement, ResourcePlacement } from './types';

/** Placement rules (02_GDD §3 constraints, 04 §5 pipeline steps 4 to 7). */

const dist = (a: TileCoord, b: TileCoord): number => Math.hypot(a.tx - b.tx, a.ty - b.ty);

export interface Occupancy {
  /** 1 = tile taken by spawn area, POI footprint, dock or node. */
  taken: Uint8Array;
  grid: TerrainGrid;
}

export const createOccupancy = (grid: TerrainGrid): Occupancy => ({ taken: new Uint8Array(grid.widthTiles * grid.heightTiles), grid });
const idx = (g: TerrainGrid, tx: number, ty: number): number => ty * g.widthTiles + tx;
export const isTaken = (o: Occupancy, tx: number, ty: number): boolean => o.taken[idx(o.grid, tx, ty)] === 1;
export function take(o: Occupancy, tx: number, ty: number, w = 1, h = 1): void {
  for (let y = ty; y < ty + h; y += 1) for (let x = tx; x < tx + w; x += 1) if (x >= 0 && y >= 0 && x < o.grid.widthTiles && y < o.grid.heightTiles) o.taken[idx(o.grid, x, y)] = 1;
}

function rectAll(g: TerrainGrid, tx: number, ty: number, w: number, h: number, pred: (x: number, y: number) => boolean): boolean {
  if (tx < 0 || ty < 0 || tx + w > g.widthTiles || ty + h > g.heightTiles) return false;
  for (let y = ty; y < ty + h; y += 1) for (let x = tx; x < tx + w; x += 1) if (!pred(x, y)) return false;
  return true;
}

/** Spawn: the buildable tile closest to the island centre with a flat 6x6 camp area. */
export const SPAWN_AREA_TILES = 6;
export function findSpawn(g: TerrainGrid): TileCoord | null {
  const cx = Math.floor(g.widthTiles / 2);
  const cy = Math.floor(g.heightTiles / 2);
  const half = Math.floor(SPAWN_AREA_TILES / 2);
  const isCamp = (x: number, y: number): boolean => {
    const t = terrainAt(g, x, y);
    return t === 'grass' || t === 'forest_floor';
  };
  let best: TileCoord | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (let y = half; y < g.heightTiles - half; y += 1) {
    for (let x = half; x < g.widthTiles - half; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d >= bestD) continue;
      if (rectAll(g, x - half, y - half, SPAWN_AREA_TILES, SPAWN_AREA_TILES, isCamp)) {
        best = { tx: x, ty: y };
        bestD = d;
      }
    }
  }
  return best;
}

/** Docks: sand tiles touching deep water, reachable from spawn, spaced apart. */
export function placeDocks(g: TerrainGrid, rng: Rng, spawn: TileCoord, reach: Uint8Array, want: number, minSpacing: number): TileCoord[] {
  const candidates: TileCoord[] = [];
  for (let y = 0; y < g.heightTiles; y += 1) {
    for (let x = 0; x < g.widthTiles; x += 1) {
      if (terrainAt(g, x, y) !== 'sand' || !reach[idx(g, x, y)]) continue;
      if (nearTerrain(g, x, y, 1, (t) => t === 'deep_water' || t === 'shallow_water')) candidates.push({ tx: x, ty: y });
    }
  }
  const docks: TileCoord[] = [];
  for (const c of rng.shuffle(candidates)) {
    if (docks.length >= want) break;
    if (dist(c, spawn) < 8) continue;
    if (docks.every((d) => dist(d, c) >= minSpacing)) docks.push(c);
  }
  return docks;
}

export interface PoiPlacementOptions {
  islandId: string;
  template: IslandTemplate;
  spawn: TileCoord;
  reach: Uint8Array;
  occupancy: Occupancy;
  rng: Rng;
  /** M13: docks already placed, for POIs that must keep their distance (boss_lair). */
  docks?: readonly TileCoord[];
  /** M13: the world's last island, which alone places final_gate. */
  isFinal?: boolean;
}

/** M13: guardian arenas and the final gate are placed first so every later POI and node routes around them. */
const POI_PRIORITY: Readonly<Partial<Record<PoiId, number>>> = { boss_lair: 0, final_gate: 1 };

/** Marks every tile within `radius` of the centre as taken (a cleared arena). */
function takeDisc(o: Occupancy, cx: number, cy: number, radius: number): void {
  for (let y = Math.max(0, cy - radius); y <= Math.min(o.grid.heightTiles - 1, cy + radius); y += 1) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(o.grid.widthTiles - 1, cx + radius); x += 1) if (Math.hypot(x - cx, y - cy) <= radius) take(o, x, y);
  }
}

/** Radius of the cleared arena around a placed POI, in tiles (0 for ordinary POIs). */
export const arenaRadiusOf = (poiId: PoiId): number => {
  const reward = POI_BY_ID[poiId].reward;
  return reward.kind === 'boss_arena' ? reward.arenaRadiusTiles : 0;
};

/** Authored POI templates placed on buildable, reachable slots with spacing (02 §3, §13). */
export function placePois(opts: PoiPlacementOptions): PoiPlacement[] {
  const { template, spawn, reach, occupancy, rng } = opts;
  const g = occupancy.grid;
  const placed: PoiPlacement[] = [];
  const coastal = (x: number, y: number): boolean => nearTerrain(g, x, y, 3, (t) => t === 'deep_water' || t === 'shallow_water');
  const ordered = [...template.poiIds].sort((x, y) => (POI_PRIORITY[x] ?? 2) - (POI_PRIORITY[y] ?? 2));
  for (const poiId of ordered) {
    // waystones are placed afterwards from their own stream so they never shift the layout of older islands
    if (poiId === 'waystone') continue;
    // only the world's final island holds the gate
    if (poiId === 'final_gate' && opts.isFinal !== true) continue;
    const poi = POI_BY_ID[poiId];
    const { width: w, height: h } = poi.footprintTiles;
    const coastalPoi = poiId === 'shipwreck';
    const buildable = (x: number, y: number): boolean =>
      (coastalPoi ? isPassable(g, x, y) : isBuildable(g, x, y)) && !isTaken(occupancy, x, y) && (coastalPoi || reach[idx(g, x, y)] === 1);
    const arena = arenaRadiusOf(poiId);
    const baseSpawn = template.spawnSafeRadiusTiles * 0.6;
    // POIs with a dock distance (the lair) try the full distance first, then relax so a small island still gets one (02 §19: "far from the dock")
    const keep = poi.minDockDistanceTiles;
    const tiers: { dock: number; spawn: number }[] =
      keep === undefined || !opts.docks || opts.docks.length === 0
        ? [{ dock: 0, spawn: baseSpawn }]
        : [
            { dock: keep, spawn: Math.max(baseSpawn, arena + 6) },
            { dock: Math.floor(keep * 0.75), spawn: Math.max(baseSpawn, arena + 6) },
            { dock: Math.floor(keep / 2), spawn: baseSpawn },
            { dock: 0, spawn: baseSpawn },
          ];
    let chosen: TileCoord | null = null;
    for (const tier of tiers) {
      for (let tries = 0; tries < (tiers.length === 1 ? 400 : 150) && chosen === null; tries += 1) {
        const ox = rng.int(0, g.widthTiles - w);
        const oy = rng.int(0, g.heightTiles - h);
        const centre = { tx: ox + Math.floor(w / 2), ty: oy + Math.floor(h / 2) };
        if (dist(centre, spawn) < tier.spawn) continue;
        if (tier.dock > 0 && (opts.docks ?? []).some((d) => dist(d, centre) < tier.dock)) continue;
        if (coastalPoi && !coastal(centre.tx, centre.ty)) continue;
        const interact = { tx: ox + Math.floor(w / 2), ty: oy + h - 1 };
        if (!isBuildable(g, interact.tx, interact.ty) || reach[idx(g, interact.tx, interact.ty)] !== 1) continue;
        if (!placed.every((p) => dist({ tx: p.origin.tx + Math.floor(w / 2), ty: p.origin.ty + Math.floor(h / 2) }, centre) >= Math.max(poi.minSpacingTiles, POI_BY_ID[p.poiId].minSpacingTiles))) continue;
        if (!rectAll(g, ox, oy, w, h, buildable)) continue;
        chosen = { tx: ox, ty: oy };
      }
      if (chosen !== null) break;
    }
    if (chosen === null) continue;
    take(occupancy, chosen.tx - 1, chosen.ty - 1, w + 2, h + 2);
    if (arena > 0) takeDisc(occupancy, chosen.tx + Math.floor(w / 2), chosen.ty + Math.floor(h / 2), arena);
    const rotation = ([0, 90, 180, 270] as const)[rng.int(0, 3)] ?? 0;
    placed.push({
      id: `${opts.islandId}:poi:${placed.length}`,
      poiId,
      origin: chosen,
      rotation,
      interactTile: { tx: chosen.tx + Math.floor(w / 2), ty: chosen.ty + h - 1 },
    });
  }
  return placed;
}

/** Which terrain each node type grows on, and how close to rock/water it wants to be. */
/** ASSUMPTION: density = nodes per reachable land tile; tuned so a 96-tile island reads clearly. */
const NODE_HABITAT: Readonly<Record<ResourceNodeId, { terrain: readonly TerrainTile[]; near?: { terrain: TerrainTile; distance: number }; density: number }>> = {
  young_tree: { terrain: ['forest_floor', 'grass'], density: 0.02 },
  fallen_branch: { terrain: ['forest_floor', 'grass'], density: 0.006 },
  flint_rock: { terrain: ['grass', 'sand', 'forest_floor'], near: { terrain: 'rock', distance: 3 }, density: 0.004 },
  stone_rock: { terrain: ['grass', 'sand', 'forest_floor'], near: { terrain: 'rock', distance: 3 }, density: 0.004 },
  fiber_patch: { terrain: ['grass', 'sand'], density: 0.008 },
  berry_bush: { terrain: ['grass'], density: 0.005 },
  herb_patch: { terrain: ['forest_floor'], density: 0.004 },
  iron_vein: { terrain: ['grass', 'forest_floor'], near: { terrain: 'rock', distance: 2 }, density: 0.002 },
  // M13 (v3 islands only): densities are ASSUMPTIONS; minimums come from the template's guaranteedNodes.
  mushroom_cluster: { terrain: ['forest_floor', 'grass'], density: 0.004 },
  reed_bed: { terrain: ['sand', 'grass'], near: { terrain: 'shallow_water', distance: 3 }, density: 0.008 },
  bog_iron_deposit: { terrain: ['grass', 'forest_floor', 'sand'], near: { terrain: 'shallow_water', distance: 4 }, density: 0.003 },
  frost_lichen_patch: { terrain: ['grass', 'forest_floor', 'sand'], density: 0.006 },
  ice_crystal_node: { terrain: ['grass', 'sand', 'forest_floor'], near: { terrain: 'rock', distance: 3 }, density: 0.002 },
  ember_ore_vein: { terrain: ['grass', 'sand', 'forest_floor'], near: { terrain: 'rock', distance: 3 }, density: 0.003 },
  obsidian_outcrop: { terrain: ['grass', 'sand', 'forest_floor'], near: { terrain: 'rock', distance: 3 }, density: 0.002 },
};

export interface ResourcePlacementOptions {
  islandId: string;
  template: IslandTemplate;
  spawn: TileCoord;
  reach: Uint8Array;
  occupancy: Occupancy;
  rng: Rng;
}

/**
 * Distributes nodes by biome and guarantees template minimums. If a habitat
 * cannot satisfy a minimum, falls back to any reachable buildable tile so the
 * starter guarantee (05 §12) always holds; validation reports if even that fails.
 */
export function placeResources(opts: ResourcePlacementOptions): ResourcePlacement[] {
  const { template, reach, occupancy, rng, spawn } = opts;
  const g = occupancy.grid;
  const landArea = reach.reduce<number>((n, v) => n + v, 0);
  const placements: ResourcePlacement[] = [];
  const free = (x: number, y: number): boolean => isBuildable(g, x, y) && reach[idx(g, x, y)] === 1 && !isTaken(occupancy, x, y) && dist({ tx: x, ty: y }, spawn) > 3;

  for (const nodeId of template.resourceNodeIds) {
    const habitat = NODE_HABITAT[nodeId];
    const min = template.guaranteedNodes.find((n) => n.nodeId === nodeId)?.min ?? 0;
    const scale = template.nodeDensityScale?.find((n) => n.nodeId === nodeId)?.scale ?? 1;
    const target = Math.max(min, Math.floor(landArea * habitat.density * scale));
    const preferred: TileCoord[] = [];
    const fallback: TileCoord[] = [];
    for (let y = 0; y < g.heightTiles; y += 1) {
      for (let x = 0; x < g.widthTiles; x += 1) {
        if (!free(x, y)) continue;
        const t = terrainAt(g, x, y);
        if (!habitat.terrain.includes(t)) {
          fallback.push({ tx: x, ty: y });
          continue;
        }
        if (habitat.near && !nearTerrain(g, x, y, habitat.near.distance, (n) => n === habitat.near?.terrain)) {
          fallback.push({ tx: x, ty: y });
          continue;
        }
        preferred.push({ tx: x, ty: y });
      }
    }
    let count = 0;
    for (const pool of [rng.shuffle(preferred), rng.shuffle(fallback)]) {
      for (const tile of pool) {
        if (count >= target) break;
        if (isTaken(occupancy, tile.tx, tile.ty)) continue;
        // keep one tile of breathing room so silhouettes stay readable (03 §5)
        if (nearTaken(occupancy, tile.tx, tile.ty)) continue;
        take(occupancy, tile.tx, tile.ty);
        placements.push({ id: `${opts.islandId}:node:${placements.length}`, nodeId, tile });
        count += 1;
      }
      // only use fallback tiles to reach the guaranteed minimum, not the density target
      if (count >= min) break;
    }
  }
  return placements;
}

function nearTaken(o: Occupancy, tx: number, ty: number): boolean {
  for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if ((dx !== 0 || dy !== 0) && tx + dx >= 0 && ty + dy >= 0 && tx + dx < o.grid.widthTiles && ty + dy < o.grid.heightTiles && isTaken(o, tx + dx, ty + dy)) return true;
  return false;
}

export interface EnemyZoneOptions {
  islandId: string;
  template: IslandTemplate;
  spawn: TileCoord;
  reach: Uint8Array;
  occupancy: Occupancy;
  rng: Rng;
  pois: PoiPlacement[];
}

/** Enemy zones on reachable land outside the spawn protection radius (02 §3). */
export function placeEnemyZones(opts: EnemyZoneOptions): EnemyZone[] {
  const { template, spawn, reach, occupancy, rng, pois } = opts;
  const g = occupancy.grid;
  if (template.enemyIds.length === 0) return [];
  const landArea = reach.reduce<number>((n, v) => n + v, 0);
  // ASSUMPTION: one zone per ~900 reachable tiles, scaled by the template's enemyPressure (M13; 1 for Hearth and every v1/v2 island)
  const want = Math.max(2, Math.floor((landArea / 900) * template.enemyPressure));
  const arenas = pois.filter((p) => arenaRadiusOf(p.poiId) > 0).map((p) => ({ centre: { tx: p.interactTile.tx, ty: p.origin.ty + Math.floor(POI_BY_ID[p.poiId].footprintTiles.height / 2) }, radius: arenaRadiusOf(p.poiId) }));
  const zones: EnemyZone[] = [];
  const guardIds = new Set<EnemyId>();

  // guarded POIs get their guardian first
  for (const p of pois) {
    const guard = POI_BY_ID[p.poiId].guardEnemyId;
    if (guard && template.enemyIds.includes(guard)) {
      zones.push({ id: `${opts.islandId}:zone:${zones.length}`, enemyId: guard, center: p.interactTile, radiusTiles: 4, count: 1 });
      guardIds.add(guard);
    }
  }
  const roaming = template.enemyIds.filter((e) => ENEMY_BY_ID[e].behavior !== 'guardian');
  for (let tries = 0; tries < 600 && zones.length < want + guardIds.size; tries += 1) {
    const tx = rng.int(0, g.widthTiles - 1);
    const ty = rng.int(0, g.heightTiles - 1);
    if (!isPassable(g, tx, ty) || reach[idx(g, tx, ty)] !== 1) continue;
    const centre = { tx, ty };
    if (dist(centre, spawn) < template.spawnSafeRadiusTiles + 6) continue;
    if (!zones.every((z) => dist(z.center, centre) >= 14)) continue;
    // guardian arenas stay empty until M14
    if (arenas.some((a) => dist(a.centre, centre) <= a.radius + 2)) continue;
    const enemyId = rng.pick(roaming);
    if (!enemyId) break;
    const def = ENEMY_BY_ID[enemyId];
    const count = def.behavior === 'lunger' ? rng.int(2, 3) : 1;
    zones.push({ id: `${opts.islandId}:zone:${zones.length}`, enemyId, center: centre, radiusTiles: 6, count });
  }
  return zones;
}

export { reachableFrom };

export interface WaystonePlacementOptions {
  islandId: string;
  spawn: TileCoord;
  docks: readonly TileCoord[];
  reach: Uint8Array;
  occupancy: Occupancy;
  rng: Rng;
  /** POIs already placed; waystone ids continue their numbering so existing ids never change. */
  existing: readonly PoiPlacement[];
  sizeTiles: number;
}

/** 05 §8: one waystone within this many tiles of a dock. */
export const WAYSTONE_DOCK_RADIUS_TILES = 12;
const WAYSTONE_SPACING_STEPS = [40, 28, 20, 12, 6, 0] as const;

/**
 * Waystones (M11): at least two per island, one within WAYSTONE_DOCK_RADIUS_TILES of a dock. Runs after
 * everything else with its own rng, so docks, POIs, resources and enemies are identical to a
 * pre-waystone island. Spacing relaxes step by step rather than failing.
 */
export function placeWaystones(opts: WaystonePlacementOptions): PoiPlacement[] {
  const { occupancy, rng, spawn, docks, reach } = opts;
  const g = occupancy.grid;
  const poi = POI_BY_ID.waystone;
  const { width: w, height: h } = poi.footprintTiles;
  const free = (x: number, y: number): boolean => isBuildable(g, x, y) && !isTaken(occupancy, x, y) && reach[idx(g, x, y)] === 1;
  const centreOf = (o: TileCoord): TileCoord => ({ tx: o.tx + Math.floor(w / 2), ty: o.ty + Math.floor(h / 2) });
  const candidates: TileCoord[] = [];
  for (let oy = 0; oy <= g.heightTiles - h; oy += 1) for (let ox = 0; ox <= g.widthTiles - w; ox += 1) if (rectAll(g, ox, oy, w, h, free)) candidates.push({ tx: ox, ty: oy });
  const shuffled = rng.shuffle(candidates);
  const want = opts.sizeTiles >= 128 ? 3 : 2;
  const placed: TileCoord[] = [];
  const pick = (pool: readonly TileCoord[], spacingFor: (spacing: number) => (c: TileCoord) => boolean): TileCoord | null => {
    for (const spacing of WAYSTONE_SPACING_STEPS) {
      const ok = spacingFor(spacing);
      const found = pool.find((c) => ok(c) && rectAll(g, c.tx, c.ty, w, h, (x, y) => !isTaken(occupancy, x, y)));
      if (found) return found;
    }
    return null;
  };
  const apartFromPlaced = (spacing: number) => (c: TileCoord): boolean => placed.every((p) => dist(centreOf(p), centreOf(c)) >= spacing);

  // 1) the dock waystone: close to a dock but outside its 3x3 pad
  const nearDock = shuffled.filter((c) => docks.some((d) => dist(centreOf(c), d) <= WAYSTONE_DOCK_RADIUS_TILES && dist(centreOf(c), d) >= 3));
  const first = nearDock[0] ?? [...shuffled].sort((a, b) => Math.min(...docks.map((d) => dist(centreOf(a), d))) - Math.min(...docks.map((d) => dist(centreOf(b), d))))[0];
  const out: PoiPlacement[] = [];
  const commit = (origin: TileCoord): void => {
    placed.push(origin);
    take(occupancy, origin.tx - 1, origin.ty - 1, w + 2, h + 2);
    out.push({
      id: `${opts.islandId}:poi:${opts.existing.length + out.length}`,
      poiId: 'waystone',
      origin,
      rotation: ([0, 90, 180, 270] as const)[rng.int(0, 3)] ?? 0,
      interactTile: { tx: origin.tx + Math.floor(w / 2), ty: origin.ty + h - 1 },
    });
  };
  if (first) commit(first);
  // 2) the rest: spread out, away from spawn when possible
  while (out.length < want) {
    const awayFromSpawn = shuffled.filter((c) => dist(centreOf(c), spawn) >= 10);
    const next = pick(awayFromSpawn, apartFromPlaced) ?? pick(shuffled, apartFromPlaced);
    if (!next) break;
    commit(next);
  }
  return out;
}
