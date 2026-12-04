import { describe, expect, it } from 'vitest';
import { afflictionToast, chipSignature, formatRemaining, hazardHint, loadSeenHints, saveSeenHints, statusChips, statusToast, takeHazardHint, visibleChips } from './status';

describe('formatRemaining', () => {
  it('formats m:ss and rounds up so an active status never reads 0:00', () => {
    expect(formatRemaining(65)).toBe('1:05');
    expect(formatRemaining(0.2)).toBe('0:01');
    expect(formatRemaining(120)).toBe('2:00');
    expect(formatRemaining(-5)).toBe('0:00');
  });
});

describe('statusChips', () => {
  it('is empty for a player with no status, including when the fields are absent', () => {
    expect(statusChips({}, 50)).toEqual([]);
    expect(statusChips({ poisonWardUntil: 0, warmthUntil: 0, poisoned: false, chilled: false }, 50)).toEqual([]);
  });
  it('shows timed buffs with their time left and drops them once expired', () => {
    const chips = statusChips({ poisonWardUntil: 170, warmthUntil: 200 }, 100);
    expect(chips.map((c) => c.text)).toEqual(['Warded 1:10', 'Warm 1:40']);
    expect(chips.every((c) => c.kind === 'buff')).toBe(true);
    expect(statusChips({ poisonWardUntil: 100, warmthUntil: 99 }, 100)).toEqual([]);
  });
  it('shows poisoned and cold as words, debuffs first, each with an icon', () => {
    const chips = statusChips({ poisoned: true, chilled: true, warmthUntil: 160 }, 100);
    expect(chips.map((c) => c.id)).toEqual(['poisoned', 'chilled', 'warmth']);
    expect(chips.map((c) => c.label)).toEqual(['Poisoned', 'Cold', 'Warm']);
    expect(chips.map((c) => c.icon)).toEqual(['poisoned', 'cold', 'warm']);
    expect(chips[0]?.kind).toBe('debuff');
    expect(chips[0]?.remainingSeconds).toBeNull();
  });
  it('names the counter in the detail from the catalogue', () => {
    expect(statusChips({ poisoned: true }, 0)[0]?.detail).toContain('Herbal Tonic');
    expect(statusChips({ chilled: true }, 0)[0]?.detail).toContain('Warming Stew');
  });
  it('has a signature that changes with the visible text only', () => {
    const a = chipSignature(statusChips({ poisonWardUntil: 170 }, 100));
    const b = chipSignature(statusChips({ poisonWardUntil: 170 }, 100.2));
    const c = chipSignature(statusChips({ poisonWardUntil: 170 }, 101));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('statusToast', () => {
  it('announces a started status with its duration and an ended one as worn off', () => {
    expect(statusToast('poison_ward', true, 220, 100)).toBe('Poison ward for 2:00.');
    expect(statusToast('warmth', true, 340, 100)).toBe('Warmth for 4:00.');
    expect(statusToast('warmth', false, 0, 100)).toBe('Warmth wore off.');
  });
});

describe('hazard hints', () => {
  it('explains each hazard once with its counter', () => {
    expect(hazardHint('poison_pool')).toContain('Herbal Tonic');
    expect(hazardHint('cold')).toContain('Warming Stew');
    expect(hazardHint('cold')).toContain('campfire');
    expect(hazardHint('heat_vent')).toContain('ring');
  });
  it('hands out a hint only the first time, per hazard', () => {
    const seen = new Set<string>();
    expect(takeHazardHint(seen, 'poison_pool')).toContain('poison');
    expect(takeHazardHint(seen, 'poison_pool')).toBeNull();
    expect(takeHazardHint(seen, 'heat_vent')).not.toBeNull();
    expect(takeHazardHint(seen, 'mystery')).toBeNull();
  });
  it('persists the seen set and survives bad storage', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveSeenHints(storage, new Set(['cold']));
    expect([...loadSeenHints(storage)]).toEqual(['cold']);
    store.set('ashen.hazardHints', '{not json');
    expect(loadSeenHints(storage).size).toBe(0);
    expect(loadSeenHints(undefined).size).toBe(0);
    expect(() => saveSeenHints({ setItem: () => { throw new Error('full'); } }, new Set(['x']))).not.toThrow();
  });
});

describe('visibleChips', () => {
  it('hides every chip while the player is dead and restores them on respawn', () => {
    const chips = ['poisoned', 'poison_ward'];
    expect(visibleChips(chips, true)).toEqual(chips);
    expect(visibleChips(chips, false)).toEqual([]);
  });
});

describe('boss afflictions (M14)', () => {
  it('shows slow, poison and burn with percent and time left, debuffs only', () => {
    const chips = statusChips({ slowUntil: 110, slowFraction: 0.4, poisonUntil: 105, poisonPerSecond: 3, burnUntil: 103, burnPerSecond: 4 }, 100);
    expect(chips.map((c) => c.text)).toEqual(['Slowed 40% 0:10', 'Poisoned 0:05', 'Burning 0:03']);
    expect(chips.every((c) => c.kind === 'debuff')).toBe(true);
    expect(chips.map((c) => c.icon)).toEqual(['slowed', 'poisoned', 'burning']);
  });
  it('drops them when they end and never doubles the pool poison chip', () => {
    expect(statusChips({ slowUntil: 90, burnUntil: 0 }, 100)).toEqual([]);
    const both = statusChips({ poisoned: true, poisonUntil: 120 }, 100);
    expect(both.map((c) => c.id)).toEqual(['poisoned']);
  });
  it('words the start toast', () => {
    expect(afflictionToast('slow', 0.4)).toBe('Slowed by 40%.');
    expect(afflictionToast('burn', 4)).toContain('Burning');
  });
});
