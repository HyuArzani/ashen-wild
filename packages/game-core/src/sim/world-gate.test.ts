import { describe, expect, it } from 'vitest';
import { FINAL_DOCK_GATE_ENABLED, FINAL_DOCK_GUARDIANS_REQUIRED, finalDockUnlocked, initialLockedIslandIds, unlockIsland, type WorldSim } from './world';

const plan = (n: number) => Array.from({ length: n }, (_, i) => ({ islandId: `island_${i}` }));
const world = (known: string[], locked: string[]): WorldSim => ({ islands: {}, knownIslandIds: known, lockedIslandIds: locked });

describe('final dock gate (M13)', () => {
  it('is on from M14 (D7): the final island of a rolled plan starts hidden', () => {
    expect(FINAL_DOCK_GATE_ENABLED).toBe(true);
    expect(initialLockedIslandIds(plan(5))).toEqual(['island_4']);
    expect(initialLockedIslandIds(plan(5), { gateEnabled: false })).toEqual([]);
  });

  it('locks only the last island of a rolled plan when the gate is on', () => {
    expect(initialLockedIslandIds(plan(3), { gateEnabled: true })).toEqual(['island_2']);
    expect(initialLockedIslandIds(plan(5), { gateEnabled: true })).toEqual(['island_4']);
    // a legacy two-island world has no final island
    expect(initialLockedIslandIds(plan(2), { gateEnabled: true })).toEqual([]);
    // an already unlocked world stays unlocked across a reload
    expect(initialLockedIslandIds(plan(4), { gateEnabled: true, alreadyUnlocked: true })).toEqual([]);
  });

  it('needs two guardians', () => {
    expect(FINAL_DOCK_GUARDIANS_REQUIRED).toBe(2);
    expect([0, 1, 2, 3].map(finalDockUnlocked)).toEqual([false, false, true, true]);
  });

  it('unlocking appends the island to the known list once and reports no change the second time', () => {
    const w = world(['island_0', 'island_1'], ['island_2']);
    const opened = unlockIsland(w, 'island_2');
    expect(opened).not.toBe(w);
    expect(opened.knownIslandIds).toEqual(['island_0', 'island_1', 'island_2']);
    expect(opened.lockedIslandIds).toEqual([]);
    expect(unlockIsland(opened, 'island_2')).toBe(opened);
    expect(unlockIsland(w, 'island_1')).toBe(w);
  });
});
