import type { TileCoord } from '@ashen/game-core';
import { HAZARD_BY_ID, POI_BY_ID, type IslandTemplate } from '@ashen/game-data';
import { isTaken, take, type Occupancy } from './placement';
import type { Rng } from './rng';
import { isBuildable } from './terrain';
import type { HazardPlacement, PoiPlacement } from './types';

/**
 * M13 hazard placement from the island's own `hazard` seed stream (v3 and later). Poison pools (Murkmire) and heat vents (Cinder) are
 * discs on dry buildable ground, kept away from the spawn safe radius, docks, POIs, waystones, the lair arena, nodes and each other.
 * The ambient hazard (`cold`) is island-wide and never placed.
 */

const dist = (a: TileCoord, b: TileCoord): number => Math.hypot(a.tx - b.tx, a.ty - b.ty);

/** Clear ground kept around a dock, spawn and a POI, beyond the disc radius. */
export const HAZARD_DOCK_MARGIN_TILES = 3;
export const HAZARD_POI_MARGIN_TILES = 2;
export const HAZARD_DISC_GAP_TILES = 1;

export interface HazardPlacementOptions {
  islandId: string;
  template: IslandTemplate;
  spawn: TileCoord;
  docks: readonly TileCoord[];
  pois: readonly PoiPlacement[];
  occupancy: Occupancy;
  rng: Rng;
}

export function placeHazards(opts: HazardPlacementOptions): HazardPlacement[] {
  const { template, spawn, docks, pois, occupancy, rng } = opts;
  const g = occupancy.grid;
  const out: HazardPlacement[] = [];
  const poiCentres = pois.map((p) => {
    const { width, height } = POI_BY_ID[p.poiId].footprintTiles;
    return { tile: { tx: p.origin.tx + Math.floor(width / 2), ty: p.origin.ty + Math.floor(height / 2) }, reach: Math.max(width, height) / 2 + 1 };
  });
  for (const hazardId of template.hazardIds) {
    const def = HAZARD_BY_ID[hazardId];
    if (!def || def.kind === 'ambient') continue;
    const want = rng.int(def.count.min, def.count.max);
    let placedOfKind = 0;
    // A random radius first; once the island gets crowded, fall back to the smallest allowed radius, then also drop the gap between
    // discs, so the documented count is reached (M13-05). Every other clearance rule holds in all phases.
    const budget = 600;
    for (let tries = 0; tries < budget * 3 && placedOfKind < want; tries += 1) {
      const phase = Math.floor(tries / budget);
      const radius = phase === 0 ? rng.int(def.radiusTiles.min, def.radiusTiles.max) : def.radiusTiles.min;
      const gap = phase < 2 ? HAZARD_DISC_GAP_TILES : 0;
      const tile = { tx: rng.int(radius + 1, g.widthTiles - radius - 2), ty: rng.int(radius + 1, g.heightTiles - radius - 2) };
      if (dist(tile, spawn) < template.spawnSafeRadiusTiles + radius + 1) continue;
      if (docks.some((d) => dist(d, tile) < radius + HAZARD_DOCK_MARGIN_TILES)) continue;
      if (poiCentres.some((p) => dist(p.tile, tile) < radius + p.reach + HAZARD_POI_MARGIN_TILES)) continue;
      if (!discClear(occupancy, tile, radius + gap)) continue;
      out.push({ id: `${opts.islandId}:hazard:${out.length}`, hazardId, tile, radiusTiles: radius });
      takeDisc(occupancy, tile, radius + gap);
      placedOfKind += 1;
    }
  }
  return out;
}

function discClear(o: Occupancy, c: TileCoord, radius: number): boolean {
  const g = o.grid;
  for (let y = c.ty - radius; y <= c.ty + radius; y += 1) {
    for (let x = c.tx - radius; x <= c.tx + radius; x += 1) {
      if (Math.hypot(x - c.tx, y - c.ty) > radius) continue;
      if (x < 0 || y < 0 || x >= g.widthTiles || y >= g.heightTiles) return false;
      if (isTaken(o, x, y) || !isBuildable(g, x, y)) return false;
    }
  }
  return true;
}

function takeDisc(o: Occupancy, c: TileCoord, radius: number): void {
  for (let y = c.ty - radius; y <= c.ty + radius; y += 1) for (let x = c.tx - radius; x <= c.tx + radius; x += 1) if (Math.hypot(x - c.tx, y - c.ty) <= radius) take(o, x, y);
}
