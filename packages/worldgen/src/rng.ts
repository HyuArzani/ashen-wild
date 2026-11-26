/**
 * Deterministic PRNG and seed derivation (04_TECHNICAL_DESIGN §5).
 * Streams derived from the same island seed are independent: consuming one
 * never changes another, so a POI placement change cannot alter terrain.
 */

/** FNV-1a 32-bit hash of a string, mixed with a numeric seed. */
export function hashString(seed: number, text: string): number {
  let h = (0x811c9dc5 ^ (seed >>> 0)) >>> 0;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // final avalanche (murmur3 fmix32)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** `hash(worldSeed, islandId)` then `hash(islandSeed, streamName)`, as in 04 §5. */
export function deriveSeed(parent: number, ...parts: (string | number)[]): number {
  return parts.reduce<number>((acc, part) => hashString(acc, String(part)), parent >>> 0);
}

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Uniform float in [min, max). */
  range(min: number, max: number): number;
  /** True with probability p. */
  chance(p: number): boolean;
  /** Random element; undefined for an empty array. */
  pick<T>(items: readonly T[]): T | undefined;
  /** Fisher-Yates shuffle into a new array. */
  shuffle<T>(items: readonly T[]): T[];
  /** Raw 32-bit unsigned output. */
  nextU32(): number;
}

/** sfc32: small, fast, good statistical quality, 128-bit state. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  let b = hashString(seed, 'b');
  let c = hashString(seed, 'c');
  let d = hashString(seed, 'd');

  const nextU32 = (): number => {
    const t = (((a + b) >>> 0) + d) >>> 0;
    d = (d + 1) >>> 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) >>> 0;
    c = ((c << 21) | (c >>> 11)) >>> 0;
    c = (c + t) >>> 0;
    return t >>> 0;
  };
  // discard a few outputs so similar seeds decorrelate
  for (let i = 0; i < 12; i += 1) nextU32();

  const next = (): number => nextU32() / 4294967296;
  const rng: Rng = {
    nextU32,
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
    pick: (items) => (items.length === 0 ? undefined : items[Math.floor(next() * items.length)]),
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(next() * (i + 1));
        const tmp = out[i] as (typeof out)[number];
        out[i] = out[j] as (typeof out)[number];
        out[j] = tmp;
      }
      return out;
    },
  };
  return rng;
}
