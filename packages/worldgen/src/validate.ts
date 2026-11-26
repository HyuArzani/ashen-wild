import type { TileCoord } from '@ashen/game-core';
import { ISLAND_TEMPLATE_BY_ID, POI_BY_ID } from '@ashen/game-data';
import type { GeneratedIsland } from './island';
import { isBuildable, isPassable, reachableFrom, terrainAt } from './terrain';

/**
 * Generation constraints from 02_GDD §3. Returns problems; empty = valid.
 * Runs after every generation attempt and in tests across many seeds.
 */
export function validateIsland(island: GeneratedIsland): string[] {
  const problems: string[] = [];
  const { terrain: g, metadata } = island;
  const template = ISLAND_TEMPLATE_BY_ID[metadata.templateId];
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

  const mvpPois = template.poiIds.filter((id) => POI_BY_ID[id].mvp);
  for (const poiId of mvpPois) {
    if (!island.metadata.pois.some((p) => p.poiId === poiId)) problems.push(`POI ${poiId} could not be placed`);
  }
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
