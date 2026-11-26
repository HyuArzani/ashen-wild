import { describe, expect, it } from 'vitest';
import { fbm, valueNoise } from './noise';
import { createRng, deriveSeed, hashString } from './rng';

describe('deterministic rng', () => {
  it('produces identical sequences for identical seeds', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 50 }, () => a.nextU32());
    const seqB = Array.from({ length: 50 }, () => b.nextU32());
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for adjacent seeds', () => {
    const a = createRng(1);
    const b = createRng(2);
    expect(Array.from({ length: 8 }, () => a.nextU32())).not.toEqual(Array.from({ length: 8 }, () => b.nextU32()));
  });

  it('derives independent stream seeds', () => {
    const island = deriveSeed(1234, 'island_0');
    expect(deriveSeed(1234, 'island_0')).toBe(island);
    expect(deriveSeed(island, 'terrain')).not.toBe(deriveSeed(island, 'poi'));
    expect(deriveSeed(1234, 'island_1')).not.toBe(island);
    expect(hashString(0, 'a')).not.toBe(hashString(0, 'b'));
  });

  it('keeps int within inclusive bounds and shuffle a permutation', () => {
    const rng = createRng(7);
    for (let i = 0; i < 1000; i += 1) {
      const v = rng.int(3, 5);
      expect(v).toBeGreaterThanOrEqual(3);
      expect(v).toBeLessThanOrEqual(5);
    }
    const shuffled = rng.shuffle([1, 2, 3, 4, 5, 6]);
    expect([...shuffled].sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('is roughly uniform', () => {
    const rng = createRng(99);
    const buckets = new Array<number>(10).fill(0);
    for (let i = 0; i < 20000; i += 1) buckets[Math.floor(rng.next() * 10)] = (buckets[Math.floor(rng.next() * 10)] ?? 0) + 1;
    for (const b of buckets) expect(b).toBeGreaterThan(1500);
  });
});

describe('noise', () => {
  it('is deterministic and bounded', () => {
    expect(valueNoise(5, 1.5, 2.25)).toBe(valueNoise(5, 1.5, 2.25));
    for (let i = 0; i < 200; i += 1) {
      const v = fbm(11, i * 0.37, i * 0.11, { octaves: 4, frequency: 0.05, persistence: 0.5 });
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('changes with seed', () => {
    expect(fbm(1, 3, 3, { octaves: 3, frequency: 0.1, persistence: 0.5 })).not.toBe(fbm(2, 3, 3, { octaves: 3, frequency: 0.1, persistence: 0.5 }));
  });
});
