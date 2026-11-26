import { describe, expect, it } from 'vitest';
import { BALANCE, WORLD_GRID } from './constants';
import { facingFromVector, normalizeMove, stepPosition, tileCenter, worldToTile } from './movement';

const open = (): boolean => false;
const bounds = { widthTiles: 10, heightTiles: 10 };

describe('movement rules', () => {
  it('diagonal movement is not faster than cardinal (scenario 3)', () => {
    const start = { x: 160, y: 160 };
    const dt = 0.5;
    const east = stepPosition(start, { x: 1, y: 0 }, dt, bounds, open);
    const diag = stepPosition(start, { x: 1, y: 1 }, dt, bounds, open);
    const dEast = Math.hypot(east.x - start.x, east.y - start.y);
    const dDiag = Math.hypot(diag.x - start.x, diag.y - start.y);
    expect(dDiag).toBeCloseTo(dEast, 6);
    expect(dEast).toBeCloseTo(BALANCE.movement.speedUnitsPerSecond * dt, 6);
  });

  it('normalizes only vectors longer than unit length', () => {
    expect(normalizeMove(0.5, 0)).toEqual({ x: 0.5, y: 0 });
    const n = normalizeMove(3, 4);
    expect(Math.hypot(n.x, n.y)).toBeCloseTo(1);
    expect(normalizeMove(0, 0)).toEqual({ x: 0, y: 0 });
    expect(normalizeMove(Number.NaN, 1)).toEqual({ x: 0, y: 0 });
  });

  it('derives eight facings and keeps the last one when idle', () => {
    expect(facingFromVector({ x: 1, y: 0 }, 's')).toBe('e');
    expect(facingFromVector({ x: 0, y: -1 }, 's')).toBe('n');
    expect(facingFromVector({ x: -1, y: 1 }, 's')).toBe('sw');
    expect(facingFromVector({ x: 0, y: 0 }, 'nw')).toBe('nw');
  });

  it('clamps speed to the balance constant', () => {
    const start = { x: 160, y: 160 };
    const fast = stepPosition(start, { x: 1, y: 0 }, 1, bounds, open, 99999);
    expect(fast.x - start.x).toBeCloseTo(BALANCE.movement.speedUnitsPerSecond);
  });

  it('stays inside world bounds', () => {
    const p = stepPosition({ x: 5, y: 5 }, { x: -1, y: -1 }, 10, bounds, open);
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeGreaterThan(0);
    const q = stepPosition({ x: 300, y: 300 }, { x: 1, y: 1 }, 10, bounds, open);
    expect(q.x).toBeLessThan(bounds.widthTiles * WORLD_GRID.tileSizeUnits);
  });

  it('slides along a wall instead of stopping dead', () => {
    const wallAtX5 = (tx: number): boolean => tx === 5;
    const start = tileCenter(4, 4);
    const p = stepPosition(start, { x: 1, y: 1 }, 0.2, bounds, wallAtX5);
    expect(worldToTile(p.x)).toBe(4);
    expect(p.y).toBeGreaterThan(start.y);
  });
});
