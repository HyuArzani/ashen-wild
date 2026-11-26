import type { TileCoord } from '@ashen/game-core';
import { fbm } from './noise';
import { createRng, deriveSeed } from './rng';

/**
 * Island mask, terrain classes, shoreline and collision (02_GDD §3, 03 §8).
 * Terrain is a flat Uint8Array of TerrainId indices, row-major.
 */

export const TERRAIN_TILES = ['deep_water', 'shallow_water', 'sand', 'grass', 'forest_floor', 'rock'] as const;
export type TerrainTile = (typeof TERRAIN_TILES)[number];
export const TERRAIN_INDEX: Readonly<Record<TerrainTile, number>> = Object.fromEntries(TERRAIN_TILES.map((t, i) => [t, i])) as Record<TerrainTile, number>;

/** Deep water and rock block movement; shallow water is walkable (slow) shoreline. */
export const PASSABLE: Readonly<Record<TerrainTile, boolean>> = {
  deep_water: false,
  shallow_water: true,
  sand: true,
  grass: true,
  forest_floor: true,
  rock: false,
};

/** Tiles that may hold structures or resource nodes. */
export const BUILDABLE: Readonly<Record<TerrainTile, boolean>> = {
  deep_water: false,
  shallow_water: false,
  sand: true,
  grass: true,
  forest_floor: true,
  rock: false,
};

export interface TerrainGrid {
  widthTiles: number;
  heightTiles: number;
  tiles: Uint8Array;
}

export const terrainAt = (g: TerrainGrid, tx: number, ty: number): TerrainTile => {
  if (tx < 0 || ty < 0 || tx >= g.widthTiles || ty >= g.heightTiles) return 'deep_water';
  return TERRAIN_TILES[g.tiles[ty * g.widthTiles + tx] ?? 0] ?? 'deep_water';
};
export const isPassable = (g: TerrainGrid, tx: number, ty: number): boolean => PASSABLE[terrainAt(g, tx, ty)];
export const isBuildable = (g: TerrainGrid, tx: number, ty: number): boolean => BUILDABLE[terrainAt(g, tx, ty)];
export const inBounds = (g: TerrainGrid, tx: number, ty: number): boolean => tx >= 0 && ty >= 0 && tx < g.widthTiles && ty < g.heightTiles;

/** True when any of the 8 neighbours (within `distance`) matches the predicate. */
export function nearTerrain(g: TerrainGrid, tx: number, ty: number, distance: number, pred: (t: TerrainTile) => boolean): boolean {
  for (let dy = -distance; dy <= distance; dy += 1) {
    for (let dx = -distance; dx <= distance; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      if (pred(terrainAt(g, tx + dx, ty + dy))) return true;
    }
  }
  return false;
}

export interface TerrainParams {
  terrainSeed: number;
  widthTiles: number;
  heightTiles: number;
  /** Fraction of the half-size the land extends to before falloff; 0.55 to 0.75 reasonable. */
  landRadius: number;
  /** Fraction of land that becomes forest floor (0 to 1). */
  forestAmount: number;
  /** Fraction of land that becomes rock (0 to 1). */
  rockAmount: number;
}

/** Generates the terrain grid. Deterministic for the same params. */
export function generateTerrain(p: TerrainParams): TerrainGrid {
  const { widthTiles: w, heightTiles: h } = p;
  const tiles = new Uint8Array(w * h);
  const rng = createRng(p.terrainSeed);
  const maskSeed = deriveSeed(p.terrainSeed, 'mask');
  const moistureSeed = deriveSeed(p.terrainSeed, 'moisture');
  const heightSeed = deriveSeed(p.terrainSeed, 'height');
  const aspect = rng.range(0.8, 1.25);
  const angle = rng.range(0, Math.PI);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = w / 2;
  const cy = h / 2;
  const half = Math.min(w, h) / 2;

  // 1. land mask and height: radial falloff perturbed by noise
  const height = new Float32Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const rx = (dx * cos - dy * sin) * aspect;
      const ry = dx * sin + dy * cos;
      const d = Math.sqrt(rx * rx + ry * ry) / (half * p.landRadius);
      const n = fbm(maskSeed, x, y, { octaves: 4, frequency: 0.03, persistence: 0.5 });
      // force sea at the border so every island is enclosed
      const border = Math.min(x, y, w - 1 - x, h - 1 - y);
      const edgePenalty = border < 3 ? 2 : border < 6 ? (6 - border) * 0.15 : 0;
      height[y * w + x] = 1 - d + n * 0.45 - edgePenalty;
    }
  }

  const LAND = 0.0;
  const SHALLOW = -0.18;
  for (let i = 0; i < w * h; i += 1) {
    const e = height[i] ?? -1;
    tiles[i] = e > LAND ? TERRAIN_INDEX.grass : e > SHALLOW ? TERRAIN_INDEX.shallow_water : TERRAIN_INDEX.deep_water;
  }

  // 2. keep only the largest land component; drown the rest
  keepLargestLandmass({ widthTiles: w, heightTiles: h, tiles });

  // 3. biomes: sand along the coast, rock on the highest ground, forest by moisture
  const landHeights: number[] = [];
  for (let i = 0; i < w * h; i += 1) if (tiles[i] === TERRAIN_INDEX.grass) landHeights.push(height[i] ?? 0);
  landHeights.sort((a, b) => a - b);
  const rockThreshold = landHeights[Math.floor(landHeights.length * (1 - p.rockAmount))] ?? Number.POSITIVE_INFINITY;
  const moisture = new Float32Array(w * h);
  const landMoist: number[] = [];
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (tiles[i] !== TERRAIN_INDEX.grass) continue;
      const m = fbm(moistureSeed, x, y, { octaves: 3, frequency: 0.05, persistence: 0.55 }) + fbm(heightSeed, x, y, { octaves: 2, frequency: 0.12, persistence: 0.5 }) * 0.3;
      moisture[i] = m;
      landMoist.push(m);
    }
  }
  landMoist.sort((a, b) => a - b);
  const forestThreshold = landMoist[Math.floor(landMoist.length * (1 - p.forestAmount))] ?? Number.POSITIVE_INFINITY;

  const grid: TerrainGrid = { widthTiles: w, heightTiles: h, tiles };
  const out = new Uint8Array(tiles);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (tiles[i] !== TERRAIN_INDEX.grass) continue;
      const coastal = nearTerrain(grid, x, y, 2, (t) => t === 'shallow_water' || t === 'deep_water');
      if (coastal) {
        out[i] = TERRAIN_INDEX.sand;
      } else if ((height[i] ?? 0) >= rockThreshold && !nearTerrain(grid, x, y, 3, (t) => t !== 'grass')) {
        out[i] = TERRAIN_INDEX.rock;
      } else if ((moisture[i] ?? 0) >= forestThreshold) {
        out[i] = TERRAIN_INDEX.forest_floor;
      }
    }
  }
  return { widthTiles: w, heightTiles: h, tiles: out };
}

function keepLargestLandmass(g: TerrainGrid): void {
  const { widthTiles: w, heightTiles: h, tiles } = g;
  const label = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start += 1) {
    if (tiles[start] !== TERRAIN_INDEX.grass || label[start] !== -1) continue;
    const id = sizes.length;
    let size = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length > 0) {
      const i = stack.pop() as number;
      size += 1;
      const x = i % w;
      const y = (i - x) / w;
      const neighbours = [i - 1, i + 1, i - w, i + w];
      const valid = [x > 0, x < w - 1, y > 0, y < h - 1];
      for (let k = 0; k < 4; k += 1) {
        const n = neighbours[k] as number;
        if (valid[k] && tiles[n] === TERRAIN_INDEX.grass && label[n] === -1) {
          label[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  let largest = 0;
  for (let i = 1; i < sizes.length; i += 1) if ((sizes[i] ?? 0) > (sizes[largest] ?? 0)) largest = i;
  for (let i = 0; i < w * h; i += 1) {
    if (tiles[i] === TERRAIN_INDEX.grass && label[i] !== largest) tiles[i] = TERRAIN_INDEX.shallow_water;
  }
}

/** Flood fill over passable tiles from `start`; returns a reachability mask. */
export function reachableFrom(g: TerrainGrid, start: TileCoord, blocked?: (tx: number, ty: number) => boolean): Uint8Array {
  const { widthTiles: w, heightTiles: h } = g;
  const seen = new Uint8Array(w * h);
  if (!isPassable(g, start.tx, start.ty)) return seen;
  const stack = [start.ty * w + start.tx];
  seen[start.ty * w + start.tx] = 1;
  while (stack.length > 0) {
    const i = stack.pop() as number;
    const x = i % w;
    const y = (i - x) / w;
    const steps: [number, number][] = [
      [x - 1, y],
      [x + 1, y],
      [x, y - 1],
      [x, y + 1],
    ];
    for (const [nx, ny] of steps) {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (seen[n] || !isPassable(g, nx, ny) || (blocked && blocked(nx, ny))) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  return seen;
}

export function countTerrain(g: TerrainGrid): Record<TerrainTile, number> {
  const counts = Object.fromEntries(TERRAIN_TILES.map((t) => [t, 0])) as Record<TerrainTile, number>;
  for (let i = 0; i < g.tiles.length; i += 1) counts[TERRAIN_TILES[g.tiles[i] ?? 0] ?? 'deep_water'] += 1;
  return counts;
}
