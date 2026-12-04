import type { TileCoord } from '@ashen/game-core';
import { HAZARD_BY_ID, POI_BY_ID } from '@ashen/game-data';
import type { GeneratedIsland } from './island';
import { arenaRadiusOf } from './placement';
import { isBuildable, isPassable, reachableFrom, terrainAt, TERRAIN_INDEX } from './terrain';
import { templateForVersion } from './template-version';

/**
 * Generation constraints from 02_GDD §3. Returns problems; empty = valid.
 * Runs after every generation attempt and in tests across many seeds.
 */
export function validateIsland(island: GeneratedIsland): string[] {
  const problems: string[] = [];
  const { terrain: g, metadata } = island;
  // validate against the template the island was generated from (v1/v2 islands have no lair)
  const template = templateForVersion(metadata.templateId, metadata.generatorVersion);
  const at = (t: TileCoord): number => t.ty * g.widthTiles + t.tx;

  if (!isPassable(g, metadata.spawnTile.tx, metadata.spawnTile.ty)) problems.push('spawn tile is not passable');
  const reach = reachableFrom(g, metadata.spawnTile);
  const reachable = reach.reduce<number>((n, v) => n + v, 0);
  if (reachable < (g.widthTiles * g.heightTiles) / 6) problems.push(`reachable land too small: ${reachable} tiles`);

  if (metadata.dockTiles.length < 2) problems.push(`need at least 2 docks, got ${metadata.dockTiles.length}`);
  for (const d of metadata.dockTiles) if (!reach[at(d)]) problems.push(`dock ${d.tx},${d.ty} unreachable from spawn`);

  for (const req of template.guaranteedNodes) {
    const have = island.resources.filter((r) => r.nodeId === req.nodeId).length;
    if (have < req.min) problems.push(`node ${req.nodeId}: ${have} < required ${req.min}`);
  }
  const seenTiles = new Set<string>();
  for (const r of island.resources) {
    const key = `${r.tile.tx},${r.tile.ty}`;
    if (seenTiles.has(key)) problems.push(`two nodes share tile ${key}`);
    seenTiles.add(key);
    if (!isBuildable(g, r.tile.tx, r.tile.ty)) problems.push(`node ${r.id} on non-buildable ${terrainAt(g, r.tile.tx, r.tile.ty)}`);
    if (!reach[at(r.tile)]) problems.push(`node ${r.id} unreachable from spawn`);
  }

  const mvpPois = template.poiIds.filter((id) => POI_BY_ID[id].mvp && (id !== 'final_gate' || metadata.isFinal === true));
  for (const poiId of mvpPois) {
    if (!island.metadata.pois.some((p) => p.poiId === poiId)) problems.push(`POI ${poiId} could not be placed`);
  }
  if (metadata.generatorVersion >= 3) {
    if (!metadata.pois.some((p) => p.poiId === 'boss_lair')) problems.push('island has no boss_lair');
    const gates = metadata.pois.filter((p) => p.poiId === 'final_gate').length;
    if (metadata.isFinal === true && gates !== 1) problems.push(`final island needs exactly one final_gate, got ${gates}`);
    if (metadata.isFinal !== true && gates > 0) problems.push('only the final island may hold the final_gate');
    // guardian arenas stay clear of nodes and enemy zones (empty until M14)
    for (const lair of metadata.pois.filter((p) => arenaRadiusOf(p.poiId) > 0)) {
      const { width, height } = POI_BY_ID[lair.poiId].footprintTiles;
      const c = { tx: lair.origin.tx + Math.floor(width / 2), ty: lair.origin.ty + Math.floor(height / 2) };
      const radius = arenaRadiusOf(lair.poiId);
      for (const r of island.resources) if (Math.hypot(r.tile.tx - c.tx, r.tile.ty - c.ty) <= radius) problems.push(`node ${r.id} inside the arena of ${lair.id}`);
      for (const z of metadata.enemyZones) if (Math.hypot(z.center.tx - c.tx, z.center.ty - c.ty) <= radius) problems.push(`enemy zone ${z.id} inside the arena of ${lair.id}`);
    }
  }
  if (metadata.generatorVersion >= 3) problems.push(...validateHazards(island, template.hazardIds, template.spawnSafeRadiusTiles));
  for (const p of metadata.pois) {
    const { width, height } = POI_BY_ID[p.poiId].footprintTiles;
    for (let y = p.origin.ty; y < p.origin.ty + height; y += 1) {
      for (let x = p.origin.tx; x < p.origin.tx + width; x += 1) {
        if (!isPassable(g, x, y)) problems.push(`POI ${p.id} footprint on impassable tile ${x},${y}`);
      }
    }
    if (!reach[at(p.interactTile)] || !isBuildable(g, p.interactTile.tx, p.interactTile.ty)) problems.push(`POI ${p.id} interact tile unreachable or unbuildable`);
  }

  for (const z of metadata.enemyZones) {
    const d = Math.hypot(z.center.tx - metadata.spawnTile.tx, z.center.ty - metadata.spawnTile.ty);
    const isGuard = metadata.pois.some((p) => p.interactTile.tx === z.center.tx && p.interactTile.ty === z.center.ty);
    if (!isGuard && d - z.radiusTiles < template.spawnSafeRadiusTiles) problems.push(`enemy zone ${z.id} overlaps spawn safe radius`);
  }

  // every border tile must be water so the island is enclosed
  for (let x = 0; x < g.widthTiles; x += 1) {
    if (isPassable(g, x, 0) && terrainAt(g, x, 0) !== 'shallow_water') problems.push(`land on top border at ${x}`);
    if (isPassable(g, x, g.heightTiles - 1) && terrainAt(g, x, g.heightTiles - 1) !== 'shallow_water') problems.push(`land on bottom border at ${x}`);
  }
  return problems;
}

/** Hazard rules (M13): every placed kind appears at least MIN_HAZARDS times, and no disc touches spawn, docks, POIs, nodes or the arena. */
export const MIN_PLACED_HAZARDS = 3;

function validateHazards(island: GeneratedIsland, hazardIds: readonly string[], spawnSafeRadiusTiles: number): string[] {
  const problems: string[] = [];
  const { metadata, resources } = island;
  const hazards = metadata.hazards ?? [];
  for (const id of hazardIds) {
    const def = HAZARD_BY_ID[id as keyof typeof HAZARD_BY_ID];
    if (!def || def.kind === 'ambient') continue;
    const have = hazards.filter((h) => h.hazardId === id).length;
    if (have < MIN_PLACED_HAZARDS) problems.push(`hazard ${id}: ${have} placed, need at least ${MIN_PLACED_HAZARDS}`);
  }
  if (hazardIds.length === 0 && hazards.length > 0) problems.push('island has hazards but its template lists none');
  const d = (a: TileCoord, b: TileCoord): number => Math.hypot(a.tx - b.tx, a.ty - b.ty);
  for (const h of hazards) {
    const r = h.radiusTiles;
    if (d(h.tile, metadata.spawnTile) < spawnSafeRadiusTiles + r) problems.push(`hazard ${h.id} inside the spawn safe radius`);
    for (const dock of metadata.dockTiles) if (d(h.tile, dock) < r + 1.5) problems.push(`hazard ${h.id} touches dock ${dock.tx},${dock.ty}`);
    for (const p of metadata.pois) {
      const { width, height } = POI_BY_ID[p.poiId].footprintTiles;
      const nx = Math.max(p.origin.tx, Math.min(h.tile.tx, p.origin.tx + width - 1));
      const ny = Math.max(p.origin.ty, Math.min(h.tile.ty, p.origin.ty + height - 1));
      if (Math.hypot(nx - h.tile.tx, ny - h.tile.ty) <= r) problems.push(`hazard ${h.id} overlaps POI ${p.id}`);
      const radius = arenaRadiusOf(p.poiId);
      if (radius > 0 && d(h.tile, { tx: p.origin.tx + Math.floor(width / 2), ty: p.origin.ty + Math.floor(height / 2) }) <= radius + r) problems.push(`hazard ${h.id} inside the arena of ${p.id}`);
    }
    for (const n of resources) if (d(h.tile, n.tile) <= r) problems.push(`hazard ${h.id} covers node ${n.id}`);
  }
  // solo play must stay possible without a ward: with every hazard disc treated as a wall, spawn still reaches docks and POIs
  if (hazards.length > 0) {
    const g = island.terrain;
    const tiles = new Uint8Array(g.tiles);
    for (const h of hazards) {
      for (let y = h.tile.ty - h.radiusTiles; y <= h.tile.ty + h.radiusTiles; y += 1) {
        for (let x = h.tile.tx - h.radiusTiles; x <= h.tile.tx + h.radiusTiles; x += 1) {
          if (x >= 0 && y >= 0 && x < g.widthTiles && y < g.heightTiles && Math.hypot(x - h.tile.tx, y - h.tile.ty) <= h.radiusTiles) tiles[y * g.widthTiles + x] = TERRAIN_INDEX.rock;
        }
      }
    }
    const reach = reachableFrom({ ...g, tiles }, metadata.spawnTile);
    const at = (t: TileCoord): number => t.ty * g.widthTiles + t.tx;
    for (const dock of metadata.dockTiles) if (!reach[at(dock)]) problems.push(`dock ${dock.tx},${dock.ty} is cut off by hazards`);
    for (const p of metadata.pois) if (!reach[at(p.interactTile)]) problems.push(`POI ${p.id} is cut off by hazards`);
  }
  return problems;
}
