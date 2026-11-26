import { describe, expect, it } from 'vitest';
import { EFFECT_BUDGETS, effectBudget, isLowPower } from './fx';

describe('isLowPower', () => {
  it('treats four or fewer cores as low power', () => {
    expect(isLowPower({ hardwareConcurrency: 4, touch: false })).toBe(true);
    expect(isLowPower({ hardwareConcurrency: 2, touch: true })).toBe(true);
    expect(isLowPower({ hardwareConcurrency: 8, touch: false })).toBe(false);
  });

  it('treats small memory or data saver as low power', () => {
    expect(isLowPower({ hardwareConcurrency: 8, deviceMemory: 4, touch: false })).toBe(true);
    expect(isLowPower({ hardwareConcurrency: 8, deviceMemory: 8, touch: false })).toBe(false);
    expect(isLowPower({ hardwareConcurrency: 8, saveData: true, touch: false })).toBe(true);
  });

  it('is not low power when nothing is known', () => {
    expect(isLowPower({ touch: false })).toBe(false);
  });
});

describe('effectBudget', () => {
  it('orders the caps reduced < low < touch < full', () => {
    const { reduced, low, touch, full } = EFFECT_BUDGETS;
    expect(reduced.maxParticles).toBeLessThan(low.maxParticles);
    expect(low.maxParticles).toBeLessThan(touch.maxParticles);
    expect(touch.maxParticles).toBeLessThan(full.maxParticles);
    expect(reduced.ambient).toBe(0);
  });

  it('reduced motion wins over everything else', () => {
    expect(effectBudget({ hardwareConcurrency: 16, touch: false }, true)).toBe(EFFECT_BUDGETS.reduced);
  });

  it('low power beats touch; touch beats full', () => {
    expect(effectBudget({ hardwareConcurrency: 4, touch: true }, false)).toBe(EFFECT_BUDGETS.low);
    expect(effectBudget({ hardwareConcurrency: 8, touch: true }, false)).toBe(EFFECT_BUDGETS.touch);
    expect(effectBudget({ hardwareConcurrency: 8, touch: false }, false)).toBe(EFFECT_BUDGETS.full);
  });
});
