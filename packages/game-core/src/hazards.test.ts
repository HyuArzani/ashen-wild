import { describe, expect, it } from 'vitest';
import { hazardHash, ventBurstStartedBetween, ventOffsetSeconds, ventPhaseAt, type VentTiming } from './hazards';

const TIMING: VentTiming = { cycleSeconds: 6, telegraphSeconds: 1.2, burstSeconds: 0.5 };
const ID = 'island_3:hazard:2';

/** Walks a whole cycle in small steps and returns the phases in order of first appearance with their lengths. */
function phasesOverOneCycle(id: string): { phase: string; seconds: number }[] {
  const step = 0.01;
  const out: { phase: string; seconds: number }[] = [];
  for (let t = 0; t < TIMING.cycleSeconds * 2 - 1e-9; t += step) {
    const phase = ventPhaseAt(t, id, TIMING).phase;
    const last = out[out.length - 1];
    if (last && last.phase === phase) last.seconds += step;
    else out.push({ phase, seconds: step });
  }
  return out;
}

describe('heat vent timing (M13)', () => {
  it('derives the same phase from the same clock and id every time', () => {
    for (let t = 0; t < 30; t += 0.37) expect(ventPhaseAt(t, ID, TIMING)).toEqual(ventPhaseAt(t, ID, TIMING));
  });

  it('cycles dormant, telegraph, burst with a telegraph of at least 0.8 s', () => {
    const phases = phasesOverOneCycle(ID);
    const telegraph = phases.find((p) => p.phase === 'telegraph');
    expect(telegraph?.seconds).toBeGreaterThanOrEqual(0.8);
    expect(telegraph?.seconds).toBeCloseTo(TIMING.telegraphSeconds, 1);
    const names = phases.map((p) => p.phase);
    // every telegraph is directly followed by a burst, and every burst by dormancy
    for (let i = 0; i < names.length - 1; i += 1) {
      if (names[i] === 'telegraph') expect(names[i + 1]).toBe('burst');
      if (names[i] === 'burst') expect(names[i + 1]).toBe('dormant');
    }
  });

  it('reports the time left in the phase so the client can animate the warning', () => {
    const t0 = 10;
    const s = ventPhaseAt(t0, ID, TIMING);
    const later = ventPhaseAt(t0 + s.remainingSeconds + 0.001, ID, TIMING);
    expect(later.phase).not.toBe(s.phase);
    expect(ventPhaseAt(t0 + s.remainingSeconds - 0.001, ID, TIMING).phase).toBe(s.phase);
  });

  it('gives different vents different offsets inside one cycle', () => {
    const offsets = new Set(['a', 'b', 'c', 'd', 'e'].map((n) => ventOffsetSeconds(`island_3:hazard:${n}`, TIMING.cycleSeconds).toFixed(3)));
    expect(offsets.size).toBeGreaterThan(1);
    for (const o of offsets) expect(Number(o)).toBeLessThan(TIMING.cycleSeconds);
    expect(hazardHash('x')).toBe(hazardHash('x'));
  });

  it('detects exactly one burst start per cycle however the time is sliced', () => {
    for (const dt of [0.05, 0.2, 1 / 20]) {
      let bursts = 0;
      let prev = 0;
      for (let t = dt; t <= 60 + 1e-9; t += dt) {
        if (ventBurstStartedBetween(prev, t, ID, TIMING)) bursts += 1;
        prev = t;
      }
      expect(bursts, `dt ${dt}`).toBe(10);
    }
    // the tick that detects the burst is the one where the phase turns to burst
    let prev = 0;
    for (let t = 0.05; t < 12; t += 0.05) {
      if (ventBurstStartedBetween(prev, t, ID, TIMING)) {
        expect(ventPhaseAt(t, ID, TIMING).phase).toBe('burst');
        expect(ventPhaseAt(prev, ID, TIMING).phase).not.toBe('burst');
      }
      prev = t;
    }
  });
});
