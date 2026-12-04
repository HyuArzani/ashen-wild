import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorldErrorCodeSchema } from '@ashen/protocol';
import {
  describeHelloRefusal,
  describeWorldError,
  formatAge,
  fullReason,
  isHelloRefusal,
  islandCountText,
  islandDisplayName,
  islandLabel,
  joinCodeProblem,
  lastPlayedText,
  startVisibleInterval,
  worldAge,
  worldStatus,
  type WorldFailureCode,
} from './directory';

const row = (online: number, maxPlayers: number, status: 'open' | 'aftermath' = 'open') => ({ online, maxPlayers, status });

describe('worldStatus', () => {
  it('is open while a slot is free', () => {
    expect(worldStatus(row(3, 4))).toMatchObject({ kind: 'open', label: 'Open', icon: 'status_open.svg' });
    expect(fullReason(row(0, 1))).toBeNull();
  });
  it('is full at or over the cap, with the reason', () => {
    expect(worldStatus(row(4, 4)).kind).toBe('full');
    expect(worldStatus(row(5, 4)).kind).toBe('full');
    expect(fullReason(row(4, 4))).toBe('World is full, 4/4 players online');
  });
  it('aftermath wins over full', () => {
    expect(worldStatus(row(4, 4, 'aftermath'))).toMatchObject({ kind: 'aftermath', label: 'Aftermath' });
    expect(fullReason(row(4, 4, 'aftermath'))).toBeNull();
  });
});

describe('error messages', () => {
  const codes: WorldFailureCode[] = [...WorldErrorCodeSchema.options, 'network', 'bad_response'];
  it('maps every world error code to a sentence', () => {
    for (const code of codes) expect(describeWorldError(code).length).toBeGreaterThan(10);
  });
  it('world_full names the counts when the row is known', () => {
    expect(describeWorldError('world_full', { world: { online: 4, maxPlayers: 4 } })).toContain('4/4 players online');
  });
  it('a lookup 404 talks about the code, a join 404 about the world', () => {
    expect(describeWorldError('world_not_found', { lookup: true })).toMatch(/code/);
    expect(describeWorldError('world_not_found')).toMatch(/no longer exists/);
  });
  it('maps the hello refusals and ignores other codes', () => {
    for (const code of ['WORLD_FULL', 'NOT_A_MEMBER', 'BANNED', 'WORLD_NOT_FOUND']) {
      expect(isHelloRefusal(code)).toBe(true);
      expect(describeHelloRefusal(code)).toBeTruthy();
    }
    expect(isHelloRefusal('UNAUTHENTICATED')).toBe(false);
    expect(describeHelloRefusal('nope')).toBeNull();
    expect(describeHelloRefusal(undefined)).toBeNull();
  });
});

describe('join code input', () => {
  it('flags characters the alphabet never uses', () => {
    expect(joinCodeProblem('AB0')).toMatch(/never contain 0/);
    expect(joinCodeProblem('ABC')).toBeNull();
    expect(joinCodeProblem('ABCDEF')).toBeNull();
  });
});

describe('age text', () => {
  const now = 1_000_000_000_000;
  it('scales units', () => {
    expect(formatAge(now - 10_000, now)).toBe('just now');
    expect(formatAge(now - 5 * 60_000, now)).toBe('5 min');
    expect(formatAge(now - 3 * 3_600_000, now)).toBe('3 h');
    expect(formatAge(now - 2 * 86_400_000, now)).toBe('2 d');
    expect(formatAge(now - 21 * 86_400_000, now)).toBe('3 w');
    expect(formatAge(now - 90 * 86_400_000, now)).toBe('3 mo');
  });
  it('words created and last played', () => {
    expect(worldAge(now - 2 * 86_400_000, now)).toBe('2 d old');
    expect(worldAge(now, now)).toBe('created just now');
    expect(lastPlayedText(null, now)).toBe('not played yet');
    expect(lastPlayedText(now - 3_600_000, now)).toBe('played 1 h ago');
  });
  it('prettifies island ids', () => {
    expect(islandLabel('hearth_isle')).toBe('Hearth Isle');
    expect(islandLabel('isle:3')).toBe('Isle 3');
  });
  it('names planned islands by their template when the plan is known', () => {
    const plan = [
      { islandId: 'island_0', templateId: 'hearth_isle' },
      { islandId: 'island_1', templateId: 'murkmire_isle' },
      { islandId: 'island_2', templateId: 'cinder_isle' },
    ] as const;
    expect(islandDisplayName('island_1', plan)).toBe('Murkmire Isle');
    expect(islandDisplayName('island_2', plan)).toBe('Cinder Isle');
  });
  it('is positional without a plan: island_0 is always Hearth, later islands are numbered, unknown ids stay readable', () => {
    expect(islandDisplayName('island_0')).toBe('Hearth Isle');
    expect(islandDisplayName('island_1')).toBe('Island 2');
    expect(islandDisplayName('island_3')).toBe('Island 4');
    expect(islandDisplayName('isle:9')).toBe('Isle 9');
  });
  it('shows the island count, two for rows from before M13', () => {
    expect(islandCountText({ islandCount: 4 })).toBe('4 islands');
    expect(islandCountText({})).toBe('2 islands');
  });
});

describe('startVisibleInterval', () => {
  class FakeDoc extends EventTarget {
    visibilityState = 'visible';
    set(state: 'visible' | 'hidden'): void {
      this.visibilityState = state;
      this.dispatchEvent(new Event('visibilitychange'));
    }
  }
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('ticks while visible, pauses while hidden, refreshes on return', () => {
    const doc = new FakeDoc();
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 15_000, doc);
    vi.advanceTimersByTime(30_000);
    expect(tick).toHaveBeenCalledTimes(2);
    doc.set('hidden');
    vi.advanceTimersByTime(60_000);
    expect(tick).toHaveBeenCalledTimes(2);
    doc.set('visible');
    expect(tick).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(15_000);
    expect(tick).toHaveBeenCalledTimes(4);
    stop();
  });

  it('does not start when the page begins hidden', () => {
    const doc = new FakeDoc();
    doc.visibilityState = 'hidden';
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 15_000, doc);
    vi.advanceTimersByTime(60_000);
    expect(tick).not.toHaveBeenCalled();
    stop();
  });

  it('stop clears the timer and the listener', () => {
    const doc = new FakeDoc();
    const tick = vi.fn();
    const stop = startVisibleInterval(tick, 15_000, doc);
    stop();
    vi.advanceTimersByTime(60_000);
    doc.set('hidden');
    doc.set('visible');
    expect(tick).not.toHaveBeenCalled();
  });
});
