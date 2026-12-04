import type { MapDiscovery, TileCoord } from '@ashen/game-core';

/**
 * Three-state fog of war (02_GDD §4): unexplored, discovered, visible.
 * Discovery is a per-island cell grid stored as a base64 bitset, independent
 * of chunk streaming. All functions are pure and never mutate their input.
 */

export type CellState = 'unexplored' | 'discovered' | 'visible';

export interface CellCoord {
  cx: number;
  cy: number;
}

export interface Viewer {
  tile: TileCoord;
  radiusTiles: number;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64.length; i += 1) B64_LOOKUP[B64.charAt(i)] = i;

/** Standard base64 with padding, implemented by hand so Node and browsers agree. */
export function encodeBitset(bits: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bits.length; i += 3) {
    const b0 = bits[i] ?? 0;
    const b1 = bits[i + 1];
    const b2 = bits[i + 2];
    const n = (b0 << 16) | ((b1 ?? 0) << 8) | (b2 ?? 0);
    out += B64.charAt((n >> 18) & 63);
    out += B64.charAt((n >> 12) & 63);
    out += b1 === undefined ? '=' : B64.charAt((n >> 6) & 63);
    out += b2 === undefined ? '=' : B64.charAt(n & 63);
  }
  return out;
}

/**
 * Decodes to exactly `byteLength` bytes. Shorter or empty input is zero-padded,
 * longer input is truncated, invalid characters count as zero.
 */
export function decodeBitset(b64: string, byteLength: number): Uint8Array {
  const out = new Uint8Array(byteLength);
  let o = 0;
  for (let i = 0; i < b64.length && o < byteLength; i += 4) {
    const chars = [b64.charAt(i), b64.charAt(i + 1), b64.charAt(i + 2), b64.charAt(i + 3)];
    const vals = chars.map((c) => (c === '' || c === '=' ? -1 : (B64_LOOKUP[c] ?? 0)));
    const n = ((vals[0] ?? 0) << 18) | ((vals[1] ?? 0) << 12) | (Math.max(vals[2] ?? 0, 0) << 6) | Math.max(vals[3] ?? 0, 0);
    out[o] = (n >> 16) & 255;
    o += 1;
    if (vals[2] !== -1 && o < byteLength) {
      out[o] = (n >> 8) & 255;
      o += 1;
    }
    if (vals[3] !== -1 && o < byteLength) {
      out[o] = n & 255;
      o += 1;
    }
  }
  return out;
}

function byteLengthFor(d: MapDiscovery): number {
  return Math.ceil((d.cellsWide * d.cellsHigh) / 8);
}

function bitsOf(d: MapDiscovery): Uint8Array {
  return decodeBitset(d.discoveredBits, byteLengthFor(d));
}

function inBounds(d: MapDiscovery, cx: number, cy: number): boolean {
  return Number.isInteger(cx) && Number.isInteger(cy) && cx >= 0 && cy >= 0 && cx < d.cellsWide && cy < d.cellsHigh;
}

function bitIndex(d: MapDiscovery, cx: number, cy: number): number {
  return cy * d.cellsWide + cx;
}

export function createMapDiscovery(
  islandId: string,
  bounds: { widthTiles: number; heightTiles: number },
  cellSizeTiles = 4,
): MapDiscovery {
  const cellsWide = Math.max(1, Math.ceil(bounds.widthTiles / cellSizeTiles));
  const cellsHigh = Math.max(1, Math.ceil(bounds.heightTiles / cellSizeTiles));
  return {
    islandId,
    cellSizeTiles,
    cellsWide,
    cellsHigh,
    discoveredBits: encodeBitset(new Uint8Array(Math.ceil((cellsWide * cellsHigh) / 8))),
    discoveredPoiIds: [],
  };
}

export function tileToCell(d: MapDiscovery, tile: TileCoord): CellCoord {
  return { cx: Math.floor(tile.tx / d.cellSizeTiles), cy: Math.floor(tile.ty / d.cellSizeTiles) };
}

export function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

export function isCellDiscovered(d: MapDiscovery, cx: number, cy: number): boolean {
  if (!inBounds(d, cx, cy)) return false;
  const idx = bitIndex(d, cx, cy);
  const byte = bitsOf(d)[idx >> 3] ?? 0;
  return (byte & (1 << (idx & 7))) !== 0;
}

/** Cells whose center lies within `radiusTiles` (Euclidean) of `tile`, clipped to the grid. */
function cellsWithin(d: MapDiscovery, tile: TileCoord, radiusTiles: number): CellCoord[] {
  if (radiusTiles < 0) return [];
  const size = d.cellSizeTiles;
  const r2 = radiusTiles * radiusTiles;
  const cxMin = Math.max(0, Math.floor((tile.tx - radiusTiles) / size));
  const cxMax = Math.min(d.cellsWide - 1, Math.floor((tile.tx + radiusTiles) / size));
  const cyMin = Math.max(0, Math.floor((tile.ty - radiusTiles) / size));
  const cyMax = Math.min(d.cellsHigh - 1, Math.floor((tile.ty + radiusTiles) / size));
  const out: CellCoord[] = [];
  for (let cy = cyMin; cy <= cyMax; cy += 1) {
    for (let cx = cxMin; cx <= cxMax; cx += 1) {
      const dx = cx * size + size / 2 - tile.tx;
      const dy = cy * size + size / 2 - tile.ty;
      if (dx * dx + dy * dy <= r2) out.push({ cx, cy });
    }
  }
  return out;
}

export function revealAround(
  d: MapDiscovery,
  tile: TileCoord,
  radiusTiles: number,
): { discovery: MapDiscovery; newlyRevealed: number } {
  const bits = bitsOf(d);
  let newlyRevealed = 0;
  for (const { cx, cy } of cellsWithin(d, tile, radiusTiles)) {
    const idx = bitIndex(d, cx, cy);
    const byteIdx = idx >> 3;
    const mask = 1 << (idx & 7);
    const current = bits[byteIdx] ?? 0;
    if ((current & mask) === 0) {
      bits[byteIdx] = current | mask;
      newlyRevealed += 1;
    }
  }
  if (newlyRevealed === 0) return { discovery: d, newlyRevealed: 0 };
  return { discovery: { ...d, discoveredBits: encodeBitset(bits) }, newlyRevealed };
}

/** Cells of the island's map grid (4x4 tiles by default) that contain at least one land tile: the "Map %" denominator (02 §4, assumptions). */
export function countDiscoverableCells(terrain: { widthTiles: number; heightTiles: number; tiles: Uint8Array }, cellSizeTiles = 4): number {
  const cellsWide = Math.max(1, Math.ceil(terrain.widthTiles / cellSizeTiles));
  const cellsHigh = Math.max(1, Math.ceil(terrain.heightTiles / cellSizeTiles));
  const hasLand = new Uint8Array(cellsWide * cellsHigh);
  for (let ty = 0; ty < terrain.heightTiles; ty += 1) {
    for (let tx = 0; tx < terrain.widthTiles; tx += 1) {
      // terrain indices 0 and 1 are deep and shallow water (TERRAIN_TILES order); everything else is land
      if ((terrain.tiles[ty * terrain.widthTiles + tx] ?? 0) > 1) hasLand[Math.floor(ty / cellSizeTiles) * cellsWide + Math.floor(tx / cellSizeTiles)] = 1;
    }
  }
  return hasLand.reduce<number>((n, v) => n + v, 0);
}

export function discoverPoi(d: MapDiscovery, poiEntityId: string): MapDiscovery {
  if (d.discoveredPoiIds.includes(poiEntityId)) return d;
  return { ...d, discoveredPoiIds: [...d.discoveredPoiIds, poiEntityId] };
}

export function discoveredCellCount(d: MapDiscovery): number {
  const bits = bitsOf(d);
  const total = d.cellsWide * d.cellsHigh;
  let count = 0;
  for (let idx = 0; idx < total; idx += 1) {
    if (((bits[idx >> 3] ?? 0) & (1 << (idx & 7))) !== 0) count += 1;
  }
  return count;
}

/** Cells currently in vision of any viewer, keyed "cx,cy". */
export function visibleCellKeys(d: MapDiscovery, viewers: readonly Viewer[]): Set<string> {
  const out = new Set<string>();
  for (const viewer of viewers) {
    for (const { cx, cy } of cellsWithin(d, viewer.tile, viewer.radiusTiles)) out.add(cellKey(cx, cy));
  }
  return out;
}

export function cellState(d: MapDiscovery, visible: ReadonlySet<string>, cx: number, cy: number): CellState {
  if (!inBounds(d, cx, cy)) return 'unexplored';
  if (visible.has(cellKey(cx, cy))) return 'visible';
  return isCellDiscovered(d, cx, cy) ? 'discovered' : 'unexplored';
}
