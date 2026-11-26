import { describe, expect, it } from 'vitest';
import {
  cellState,
  createMapDiscovery,
  decodeBitset,
  discoverPoi,
  discoveredCellCount,
  encodeBitset,
  isCellDiscovered,
  revealAround,
  tileToCell,
  visibleCellKeys,
} from './discovery';

const bounds = { widthTiles: 64, heightTiles: 40 };

describe('bitset base64', () => {
  it('round-trips lengths that are and are not multiples of 3', () => {
    for (const len of [0, 1, 2, 3, 4, 5, 7, 16, 33]) {
      const bits = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) bits[i] = (i * 37 + 11) & 255;
      const encoded = encodeBitset(bits);
      expect(encoded.length % 4).toBe(0);
      expect(Array.from(decodeBitset(encoded, len))).toEqual(Array.from(bits));
    }
  });

  it('matches the platform base64 encoding', () => {
    const bits = new Uint8Array([0, 255, 1, 128, 77]);
    expect(encodeBitset(bits)).toBe(Buffer.from(bits).toString('base64'));
  });

  it('treats empty input as all zeros and pads or truncates to the requested length', () => {
    expect(Array.from(decodeBitset('', 3))).toEqual([0, 0, 0]);
    expect(Array.from(decodeBitset(encodeBitset(new Uint8Array([9])), 3))).toEqual([9, 0, 0]);
    expect(Array.from(decodeBitset(encodeBitset(new Uint8Array([9, 8, 7])), 1))).toEqual([9]);
  });
});

describe('map discovery', () => {
  it('starts fully unexplored with a ceil-divided cell grid', () => {
    const d = createMapDiscovery('island_0', bounds, 4);
    expect(d.cellsWide).toBe(16);
    expect(d.cellsHigh).toBe(10);
    expect(discoveredCellCount(d)).toBe(0);
    expect(createMapDiscovery('i', { widthTiles: 65, heightTiles: 1 }, 4).cellsWide).toBe(17);
  });

  it('maps tiles to cells', () => {
    const d = createMapDiscovery('island_0', bounds, 4);
    expect(tileToCell(d, { tx: 0, ty: 0 })).toEqual({ cx: 0, cy: 0 });
    expect(tileToCell(d, { tx: 7, ty: 8 })).toEqual({ cx: 1, cy: 2 });
  });

  it('reveals the expected cells for a known radius and never mutates input', () => {
    const d0 = createMapDiscovery('island_0', bounds, 4);
    const before = d0.discoveredBits;
    // Tile (32,20) sits on a cell corner; radius 7 reaches the 4 cells whose centers are sqrt(8) away
    // plus the 8 cells at distance sqrt(40), but not those at sqrt(72) or further.
    const { discovery: d1, newlyRevealed } = revealAround(d0, { tx: 32, ty: 20 }, 7);
    expect(newlyRevealed).toBe(12);
    expect(discoveredCellCount(d1)).toBe(12);
    expect(d0.discoveredBits).toBe(before);
    expect(isCellDiscovered(d1, 8, 5)).toBe(true);
    expect(isCellDiscovered(d1, 7, 4)).toBe(true);
    expect(isCellDiscovered(d1, 9, 5)).toBe(true);
    expect(isCellDiscovered(d1, 6, 3)).toBe(false);
    expect(isCellDiscovered(d1, 10, 5)).toBe(false);
  });

  it('is idempotent and returns the same reference when nothing new is revealed', () => {
    const d0 = createMapDiscovery('island_0', bounds, 4);
    const { discovery: d1 } = revealAround(d0, { tx: 10, ty: 10 }, 5);
    const second = revealAround(d1, { tx: 10, ty: 10 }, 5);
    expect(second.newlyRevealed).toBe(0);
    expect(second.discovery).toBe(d1);
    expect(revealAround(d0, { tx: 10, ty: 10 }, -1).discovery).toBe(d0);
  });

  it('is safe at and beyond the grid edges', () => {
    const d0 = createMapDiscovery('island_0', bounds, 4);
    const { discovery: d1 } = revealAround(d0, { tx: 0, ty: 0 }, 3);
    expect(isCellDiscovered(d1, 0, 0)).toBe(true);
    expect(isCellDiscovered(d1, -1, 0)).toBe(false);
    expect(isCellDiscovered(d1, 16, 0)).toBe(false);
    expect(isCellDiscovered(d1, 0, 10)).toBe(false);
    const far = revealAround(d0, { tx: 500, ty: 500 }, 3);
    expect(far.newlyRevealed).toBe(0);
    expect(far.discovery).toBe(d0);
    const all = revealAround(d0, { tx: 32, ty: 20 }, 1000);
    expect(all.newlyRevealed).toBe(160);
    expect(discoveredCellCount(all.discovery)).toBe(160);
  });

  it('reports unexplored, discovered and visible cell states', () => {
    const d0 = createMapDiscovery('island_0', bounds, 4);
    const { discovery: d1 } = revealAround(d0, { tx: 10, ty: 10 }, 6);
    const visible = visibleCellKeys(d1, [{ tile: { tx: 10, ty: 10 }, radiusTiles: 2 }]);
    expect(visible.has('2,2')).toBe(true);
    expect(cellState(d1, visible, 2, 2)).toBe('visible');
    expect(cellState(d1, visible, 1, 1)).toBe('discovered');
    expect(cellState(d1, visible, 15, 9)).toBe('unexplored');
    expect(cellState(d1, visible, 99, 99)).toBe('unexplored');
    // Defensive: visible but never discovered still reads as visible.
    expect(cellState(d0, new Set(['5,5']), 5, 5)).toBe('visible');
    expect(cellState(d1, new Set(), 2, 2)).toBe('discovered');
  });

  it('records POIs idempotently without mutating input', () => {
    const d0 = createMapDiscovery('island_0', bounds, 4);
    const d1 = discoverPoi(d0, 'poi_1');
    expect(d1.discoveredPoiIds).toEqual(['poi_1']);
    expect(d0.discoveredPoiIds).toEqual([]);
    expect(discoverPoi(d1, 'poi_1')).toBe(d1);
    expect(discoverPoi(d1, 'poi_2').discoveredPoiIds).toEqual(['poi_1', 'poi_2']);
  });
});
