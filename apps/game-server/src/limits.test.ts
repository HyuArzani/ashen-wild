import { describe, expect, it } from 'vitest';
import { createWindowLimiter } from './limits';

describe('window limiter', () => {
  it('allows up to the cap inside the window and refuses the rest', () => {
    const l = createWindowLimiter(3, 60_000);
    expect([l.allow('a', 0), l.allow('a', 1), l.allow('a', 2)]).toEqual([true, true, true]);
    expect(l.allow('a', 3)).toBe(false);
    expect(l.allow('b', 3)).toBe(true);
  });

  it('frees capacity once hits leave the window and prunes idle keys', () => {
    const l = createWindowLimiter(2, 1000);
    expect(l.allow('a', 0)).toBe(true);
    expect(l.allow('a', 10)).toBe(true);
    expect(l.allow('a', 999)).toBe(false);
    expect(l.allow('a', 1000)).toBe(true);
    l.prune(5000);
    expect(l.allow('a', 5000)).toBe(true);
    expect(l.allow('a', 5001)).toBe(true);
  });
});
