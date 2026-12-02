import { describe, expect, it } from 'vitest';
import { nextTrapIndex } from './focusTrap';

describe('nextTrapIndex', () => {
  it('wraps forward and backward inside the dialog', () => {
    expect(nextTrapIndex(3, 0, false)).toBe(1);
    expect(nextTrapIndex(3, 2, false)).toBe(0);
    expect(nextTrapIndex(3, 0, true)).toBe(2);
    expect(nextTrapIndex(3, 2, true)).toBe(1);
  });
  it('pulls focus in from outside', () => {
    expect(nextTrapIndex(3, -1, false)).toBe(0);
    expect(nextTrapIndex(3, -1, true)).toBe(2);
  });
  it('handles an empty dialog', () => {
    expect(nextTrapIndex(0, -1, false)).toBe(-1);
  });
});
