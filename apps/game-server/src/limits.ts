/**
 * Sliding-window limiter (04 §10 "Rate-limit actions and lobby creation").
 * Pure and clock-injected so it is testable; the server keys it by remote address.
 */
export interface WindowLimiter {
  /** Returns true when the key may proceed now; records the hit when allowed. */
  allow(key: string, now: number): boolean;
  /** Drops entries older than the window so idle keys do not accumulate. */
  prune(now: number): void;
}

export function createWindowLimiter(maxHits: number, windowMs: number): WindowLimiter {
  const hits = new Map<string, number[]>();
  return {
    allow(key, now) {
      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= maxHits) {
        hits.set(key, recent);
        return false;
      }
      recent.push(now);
      hits.set(key, recent);
      return true;
    },
    prune(now) {
      for (const [key, times] of hits) {
        const recent = times.filter((t) => now - t < windowMs);
        if (recent.length === 0) hits.delete(key);
        else hits.set(key, recent);
      }
    },
  };
}
