/** Sliding-window counter keyed by string (account email or address). */
export interface Limiter {
  /** True when another attempt is allowed (does not count). */
  allowed(key: string, now?: number): boolean;
  /** Counts one attempt. */
  hit(key: string, now?: number): void;
  reset(key: string): void;
}

export function createLimiter(max: number, windowMs: number): Limiter {
  const hits = new Map<string, number[]>();
  const live = (key: string, now: number): number[] => {
    const kept = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (kept.length > 0) hits.set(key, kept);
    else hits.delete(key);
    return kept;
  };
  return {
    allowed: (key, now = Date.now()) => live(key, now).length < max,
    hit(key, now = Date.now()) {
      const kept = live(key, now);
      kept.push(now);
      hits.set(key, kept);
    },
    reset: (key) => void hits.delete(key),
  };
}
