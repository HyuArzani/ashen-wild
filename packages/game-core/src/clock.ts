import { BALANCE } from './constants';
import type { DayPhase, WorldClock } from './state';

/** Day/night cycle (02_GDD §2): 12 min day, 6 min night, configurable in BALANCE. */
export const CYCLE_SECONDS = BALANCE.dayCycle.daySeconds + BALANCE.dayCycle.nightSeconds;
/** ASSUMPTION: dawn is the first 90 s of the day segment. */
export const DAWN_SECONDS = 90;

export function advanceClock(clock: WorldClock, dtSeconds: number): WorldClock {
  let t = clock.secondsIntoCycle + dtSeconds;
  let day = clock.day;
  while (t >= CYCLE_SECONDS) {
    t -= CYCLE_SECONDS;
    day += 1;
  }
  return { day, secondsIntoCycle: t };
}

export function phaseOf(clock: WorldClock): DayPhase {
  const t = clock.secondsIntoCycle;
  const day = BALANCE.dayCycle.daySeconds;
  if (t < DAWN_SECONDS) return 'dawn';
  if (t < day - BALANCE.dayCycle.duskWarningSeconds) return 'day';
  if (t < day) return 'dusk';
  return 'night';
}

export const isNight = (clock: WorldClock): boolean => phaseOf(clock) === 'night';

/** Seconds until night begins, or 0 during night. */
export function secondsUntilNight(clock: WorldClock): number {
  return Math.max(0, BALANCE.dayCycle.daySeconds - clock.secondsIntoCycle);
}

/**
 * Ambient light 0..1 for rendering and visibility: full by day, dim at
 * night, smooth ramps through dawn and dusk. ASSUMPTION: night floor 0.25.
 */
export function ambientLight(clock: WorldClock): number {
  const t = clock.secondsIntoCycle;
  const day = BALANCE.dayCycle.daySeconds;
  const floor = 0.25;
  if (t < DAWN_SECONDS) return floor + (1 - floor) * (t / DAWN_SECONDS);
  const duskStart = day - BALANCE.dayCycle.duskWarningSeconds;
  if (t < duskStart) return 1;
  if (t < day) return 1 - (1 - floor) * ((t - duskStart) / BALANCE.dayCycle.duskWarningSeconds);
  return floor;
}

/** Clock formatted as "Day 3 · 07:30" style in-game time (24 h mapped onto the cycle, day starts 06:00). */
export function formatClock(clock: WorldClock): string {
  const hours = 6 + (clock.secondsIntoCycle / CYCLE_SECONDS) * 24;
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours % 1) * 60);
  return `Day ${clock.day + 1} · ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * M14: in-game seconds since the world began (`day * CYCLE_SECONDS + secondsIntoCycle`). Unlike an island's `worldSeconds`, this
 * survives a reload, so persisted boss times (guardian defeat, roaming due time) use it.
 */
export function clockSeconds(clock: WorldClock): number {
  return clock.day * CYCLE_SECONDS + clock.secondsIntoCycle;
}
