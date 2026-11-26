import { hashString } from './rng';

/**
 * Seeded 2D value noise with fractal octaves. Lattice values come from a
 * hash of (seed, x, y), so no permutation table state is needed and the
 * same seed always yields the same field.
 */

function lattice(seed: number, x: number, y: number): number {
  return hashString(seed, `${x},${y}`) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Value noise in [0, 1). */
export function valueNoise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const v00 = lattice(seed, x0, y0);
  const v10 = lattice(seed, x0 + 1, y0);
  const v01 = lattice(seed, x0, y0 + 1);
  const v11 = lattice(seed, x0 + 1, y0 + 1);
  const top = v00 + (v10 - v00) * tx;
  const bottom = v01 + (v11 - v01) * tx;
  return top + (bottom - top) * ty;
}

export interface FbmOptions {
  octaves: number;
  /** Base frequency in cycles per tile. */
  frequency: number;
  /** Amplitude multiplier per octave. */
  persistence: number;
}

/** Fractal value noise normalised to [-1, 1]. */
export function fbm(seed: number, x: number, y: number, opts: FbmOptions): number {
  let amplitude = 1;
  let frequency = opts.frequency;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < opts.octaves; i += 1) {
    sum += (valueNoise(hashString(seed, `o${i}`), x * frequency, y * frequency) * 2 - 1) * amplitude;
    norm += amplitude;
    amplitude *= opts.persistence;
    frequency *= 2;
  }
  return sum / norm;
}
