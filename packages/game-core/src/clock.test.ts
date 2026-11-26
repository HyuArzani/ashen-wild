import { describe, expect, it } from 'vitest';
import { BALANCE } from './constants';
import { CYCLE_SECONDS, advanceClock, ambientLight, formatClock, phaseOf, secondsUntilNight } from './clock';

describe('world clock', () => {
  it('cycles through dawn, day, dusk and night and rolls over days', () => {
    expect(phaseOf({ day: 0, secondsIntoCycle: 0 })).toBe('dawn');
    expect(phaseOf({ day: 0, secondsIntoCycle: 300 })).toBe('day');
    expect(phaseOf({ day: 0, secondsIntoCycle: BALANCE.dayCycle.daySeconds - 10 })).toBe('dusk');
    expect(phaseOf({ day: 0, secondsIntoCycle: BALANCE.dayCycle.daySeconds + 1 })).toBe('night');
    const rolled = advanceClock({ day: 0, secondsIntoCycle: CYCLE_SECONDS - 1 }, 2);
    expect(rolled).toEqual({ day: 1, secondsIntoCycle: 1 });
    expect(secondsUntilNight({ day: 0, secondsIntoCycle: 100 })).toBe(BALANCE.dayCycle.daySeconds - 100);
  });

  it('lights the world by day and dims at night with ramps', () => {
    expect(ambientLight({ day: 0, secondsIntoCycle: 300 })).toBe(1);
    expect(ambientLight({ day: 0, secondsIntoCycle: BALANCE.dayCycle.daySeconds + 60 })).toBe(0.25);
    const dusk = ambientLight({ day: 0, secondsIntoCycle: BALANCE.dayCycle.daySeconds - 45 });
    expect(dusk).toBeGreaterThan(0.25);
    expect(dusk).toBeLessThan(1);
  });

  it('formats a readable time', () => {
    expect(formatClock({ day: 2, secondsIntoCycle: 0 })).toBe('Day 3 · 06:00');
  });
});
