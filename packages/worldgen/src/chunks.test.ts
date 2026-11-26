import { WORLD_GRID } from '@ashen/game-core';
import { describe, expect, it } from 'vitest';
import { activeChunks, chunkKey, chunkTileRange, chunksInIsland, parseChunkKey, tileToChunk } from './chunks';

const S = WORLD_GRID.chunkSizeTiles;

describe('chunk coordinate model', () => {
  it('maps tiles to chunks at boundaries', () => {
    expect(tileToChunk({ tx: 0, ty: 0 })).toEqual({ cx: 0, cy: 0 });
    expect(tileToChunk({ tx: S - 1, ty: S })).toEqual({ cx: 0, cy: 1 });
    expect(tileToChunk({ tx: S, ty: 2 * S - 1 })).toEqual({ cx: 1, cy: 1 });
  });

  it('round-trips chunk keys and rejects malformed ones', () => {
    expect(parseChunkKey(chunkKey({ cx: 3, cy: 7 }))).toEqual({ cx: 3, cy: 7 });
    expect(parseChunkKey('3,-1')).toBeNull();
    expect(parseChunkKey('a,b')).toBeNull();
    expect(parseChunkKey('1,2,3')).toBeNull();
  });

  it('covers partial edge chunks row-major', () => {
    const chunks = chunksInIsland({ widthTiles: S + 1, heightTiles: 2 * S });
    expect(chunks).toEqual([
      { cx: 0, cy: 0 },
      { cx: 1, cy: 0 },
      { cx: 0, cy: 1 },
      { cx: 1, cy: 1 },
    ]);
    expect(chunksInIsland({ widthTiles: 0, heightTiles: 10 })).toEqual([]);
  });

  it('clips chunk tile ranges to the island', () => {
    const bounds = { widthTiles: S + 5, heightTiles: S };
    expect(chunkTileRange({ cx: 0, cy: 0 }, bounds)).toEqual({ x0: 0, y0: 0, x1: S, y1: S });
    expect(chunkTileRange({ cx: 1, cy: 0 }, bounds)).toEqual({ x0: S, y0: 0, x1: S + 5, y1: S });
    const outside = chunkTileRange({ cx: 5, cy: 5 }, bounds);
    expect(outside.x1 - outside.x0).toBe(0);
    expect(outside.y1 - outside.y0).toBe(0);
  });

  it('activates a clipped Chebyshev neighbourhood, deduped and sorted', () => {
    const bounds = { widthTiles: 4 * S, heightTiles: 4 * S };
    const corner = activeChunks([{ tx: 0, ty: 0 }], bounds, 1);
    expect(corner).toEqual([
      { cx: 0, cy: 0 },
      { cx: 1, cy: 0 },
      { cx: 0, cy: 1 },
      { cx: 1, cy: 1 },
    ]);

    const two = activeChunks([{ tx: S + 1, ty: S + 1 }, { tx: S + 2, ty: S + 2 }, { tx: 0, ty: 0 }], bounds, 1);
    const keys = two.map(chunkKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(two).toHaveLength(9);
    for (let i = 1; i < two.length; i += 1) {
      const a = two[i - 1];
      const b = two[i];
      if (!a || !b) throw new Error('unreachable');
      expect(a.cy < b.cy || (a.cy === b.cy && a.cx < b.cx)).toBe(true);
    }
  });

  it('uses the configured activation radius by default', () => {
    const bounds = { widthTiles: 10 * S, heightTiles: 10 * S };
    const r = WORLD_GRID.chunkActivationRadius;
    expect(activeChunks([{ tx: 5 * S, ty: 5 * S }], bounds)).toHaveLength((2 * r + 1) ** 2);
  });
});
