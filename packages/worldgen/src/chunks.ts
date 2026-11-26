import { WORLD_GRID, type ChunkCoord, type TileCoord } from '@ashen/game-core';

/** Chunk coordinate model (04_TECHNICAL_DESIGN §5). Pure functions, no state. */

export interface IslandBounds {
  widthTiles: number;
  heightTiles: number;
}

export interface TileRange {
  /** Inclusive start tile x. */
  x0: number;
  /** Inclusive start tile y. */
  y0: number;
  /** Exclusive end tile x. */
  x1: number;
  /** Exclusive end tile y. */
  y1: number;
}

const SIZE = WORLD_GRID.chunkSizeTiles;

export function tileToChunk(tile: TileCoord): ChunkCoord {
  return { cx: Math.floor(tile.tx / SIZE), cy: Math.floor(tile.ty / SIZE) };
}

export function chunkKey(c: ChunkCoord): string {
  return `${c.cx},${c.cy}`;
}

export function parseChunkKey(key: string): ChunkCoord | null {
  const match = /^(\d+),(\d+)$/.exec(key);
  if (!match) return null;
  const cx = Number(match[1]);
  const cy = Number(match[2]);
  if (!Number.isSafeInteger(cx) || !Number.isSafeInteger(cy)) return null;
  return { cx, cy };
}

function chunkCount(tiles: number): number {
  return Math.max(0, Math.ceil(tiles / SIZE));
}

/** Every chunk covering the island, row-major, including partial edge chunks. */
export function chunksInIsland(bounds: IslandBounds): ChunkCoord[] {
  const wide = chunkCount(bounds.widthTiles);
  const high = chunkCount(bounds.heightTiles);
  const out: ChunkCoord[] = [];
  for (let cy = 0; cy < high; cy += 1) {
    for (let cx = 0; cx < wide; cx += 1) out.push({ cx, cy });
  }
  return out;
}

/** Tile range of a chunk, clipped to the island. Empty range (x0 >= x1) when outside. */
export function chunkTileRange(c: ChunkCoord, bounds: IslandBounds): TileRange {
  const x0 = Math.min(c.cx * SIZE, bounds.widthTiles);
  const y0 = Math.min(c.cy * SIZE, bounds.heightTiles);
  return {
    x0,
    y0,
    x1: Math.min(x0 + SIZE, bounds.widthTiles),
    y1: Math.min(y0 + SIZE, bounds.heightTiles),
  };
}

/**
 * Chunks within a Chebyshev radius of each center's chunk, deduped, clipped to
 * the island and sorted by (cy, cx).
 */
export function activeChunks(
  centers: readonly TileCoord[],
  bounds: IslandBounds,
  radius: number = WORLD_GRID.chunkActivationRadius,
): ChunkCoord[] {
  const wide = chunkCount(bounds.widthTiles);
  const high = chunkCount(bounds.heightTiles);
  const seen = new Set<string>();
  const out: ChunkCoord[] = [];
  for (const center of centers) {
    const { cx, cy } = tileToChunk(center);
    for (let y = Math.max(0, cy - radius); y <= Math.min(high - 1, cy + radius); y += 1) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(wide - 1, cx + radius); x += 1) {
        const key = chunkKey({ cx: x, cy: y });
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ cx: x, cy: y });
      }
    }
  }
  out.sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  return out;
}
