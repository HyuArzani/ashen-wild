import type { TileCoord } from '@ashen/game-core';
import { POI_BY_ID } from '@ashen/game-data';
import type { GeneratedIsland } from './island';
import { arenaRadiusOf } from './placement';
import { isBuildable, isPassable, reachableFrom, terrainAt } from './terrain';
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
