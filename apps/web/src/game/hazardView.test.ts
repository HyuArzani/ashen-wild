import { describe, expect, it } from 'vitest';
import { ventPhaseAt } from '@ashen/game-core';
import { POOL_DECAL_SCALE, placedHazards, poolDecalSize, stepped, ventVisual } from './hazardView';

const timing = { cycleSeconds: 6, telegraphSeconds: 1.2, burstSeconds: 0.5 };

/** World seconds at which the given vent is `into` seconds into the named phase. */
function timeIn(id: string, phase: 'dormant' | 'telegraph' | 'burst', into: number): number {
  // start at 1 s so the search always enters a phase from its beginning, whatever this vent's offset is
  for (let t = 1; t < 14; t += 0.01) {
    const s = ventPhaseAt(t, id, timing);
    if (s.phase === phase && s.elapsedSeconds >= into) return t;
  }
  throw new Error('phase not found');
}

describe('ventVisual', () => {
  it('is a faint dashed outline with no fill while dormant', () => {
    const v = ventVisual(ventPhaseAt(timeIn('a', 'dormant', 0.5), 'a', timing), timing, false);
    expect(v).toMatchObject({ sprite: 'dormant', outline: 'dashed', fill: 0, fillAlpha: 0 });
    expect(v.outlineAlpha).toBeLessThan(0.5);
  });
  it('turns the ring solid and grows the fill across the telegraph', () => {
    const early = ventVisual(ventPhaseAt(timeIn('a', 'telegraph', 0.1), 'a', timing), timing, false);
    const late = ventVisual(ventPhaseAt(timeIn('a', 'telegraph', 1.0), 'a', timing), timing, false);
    expect(early.outline).toBe('solid');
    expect(late.fill).toBeGreaterThan(early.fill);
    expect(late.fill).toBeLessThanOrEqual(1);
    expect(late.fillAlpha).toBeGreaterThan(early.fillAlpha);
    expect(early.sprite).toBe('dormant');
  });
  it('swaps to the burst sprite with a full disc on the beat', () => {
    const v = ventVisual(ventPhaseAt(timeIn('a', 'burst', 0.1), 'a', timing), timing, false);
    expect(v).toMatchObject({ sprite: 'burst', outline: 'solid', fill: 1 });
  });
  it('steps the warning in quarters under reduced motion, still advancing', () => {
    const seen = new Set<number>();
    for (const into of [0.05, 0.4, 0.7, 1.1]) seen.add(ventVisual(ventPhaseAt(timeIn('b', 'telegraph', into), 'b', timing), timing, true).fill);
    for (const f of seen) expect([0.25, 0.5, 0.75, 1]).toContain(f);
    expect(seen.size).toBeGreaterThan(1);
  });
  it('gives each vent its own phase so they do not all fire together', () => {
    const phases = new Set(['v0', 'v1', 'v2', 'v3', 'v4', 'v5'].map((id) => ventPhaseAt(100, id, timing).cycleIndex + ':' + ventPhaseAt(100, id, timing).phase + ':' + Math.round(ventPhaseAt(100, id, timing).remainingSeconds * 10)));
    expect(phases.size).toBeGreaterThan(1);
  });
});

describe('helpers', () => {
  it('stepped clamps and rounds up', () => {
    expect(stepped(-1)).toBe(0.25 * 0);
    expect(stepped(0.01)).toBe(0.25);
    expect(stepped(2)).toBe(1);
  });
  it('sizes the pool decal at 1.12 times the hazard diameter', () => {
    expect(poolDecalSize(3, 32)).toBeCloseTo(3 * 2 * 32 * POOL_DECAL_SCALE);
  });
  it('reads missing hazards as none', () => {
    expect(placedHazards(undefined)).toEqual([]);
    expect(placedHazards([1])).toEqual([1]);
  });
});
