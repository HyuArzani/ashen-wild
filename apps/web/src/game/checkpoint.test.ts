import { describe, expect, it } from 'vitest';
import type { Checkpoint } from '@ashen/game-core';
import { CAMPFIRE_PROMPT, CHECKPOINT_REJECT_TEXT, WAYSTONE_PROMPT, checkpointMapSummary, checkpointOnMap, checkpointPromptText, checkpointToast, glowAlpha, glowingWaystoneId, isActiveCheckpoint, respawnDescription } from './checkpoint';

const spawn: Checkpoint = { islandId: 'island_0', kind: 'spawn', entityId: null };
const stone = (id: string, islandId = 'island_0'): Checkpoint => ({ islandId, kind: 'waystone', entityId: id });
const fire = (id: string, islandId = 'island_0'): Checkpoint => ({ islandId, kind: 'campfire', entityId: id });
const name = (id: string): string => (id === 'island_1' ? 'Cinder Reach' : 'Ashen Shore');

describe('glowingWaystoneId', () => {
  it('glows only the stone the player activated', () => {
    expect(glowingWaystoneId(stone('island_0:poi:2'))).toBe('island_0:poi:2');
  });
  it('glows nothing for spawn, campfire or a missing checkpoint', () => {
    expect(glowingWaystoneId(spawn)).toBeNull();
    expect(glowingWaystoneId(fire('s1'))).toBeNull();
    expect(glowingWaystoneId(undefined)).toBeNull();
  });
  it('switches at once when the checkpoint moves', () => {
    expect(glowingWaystoneId(stone('a'))).not.toBe(glowingWaystoneId(stone('b')));
    expect(glowingWaystoneId(fire('s1'))).toBeNull();
  });
});

describe('checkpointPromptText', () => {
  it('offers a waystone that is not active', () => {
    expect(checkpointPromptText({ kind: 'waystone', entityId: 'w1' }, spawn, 'p1')).toBe(WAYSTONE_PROMPT);
    expect(checkpointPromptText({ kind: 'waystone', entityId: 'w1' }, stone('w2'), 'p1')).toBe(WAYSTONE_PROMPT);
  });
  it('offers nothing on the active waystone or campfire', () => {
    expect(checkpointPromptText({ kind: 'waystone', entityId: 'w1' }, stone('w1'), 'p1')).toBeNull();
    expect(checkpointPromptText({ kind: 'campfire', entityId: 'c1', ownerPlayerId: 'p1' }, fire('c1'), 'p1')).toBeNull();
  });
  it('offers your own campfire only when it is not active', () => {
    expect(checkpointPromptText({ kind: 'campfire', entityId: 'c1', ownerPlayerId: 'p1' }, spawn, 'p1')).toBe(CAMPFIRE_PROMPT);
    expect(checkpointPromptText({ kind: 'campfire', entityId: 'c1', ownerPlayerId: 'p2' }, spawn, 'p1')).toBeNull();
  });
  it('isActiveCheckpoint ignores spawn', () => {
    expect(isActiveCheckpoint(spawn, 'x')).toBe(false);
    expect(isActiveCheckpoint(stone('x'), 'x')).toBe(true);
  });
});

describe('checkpointToast', () => {
  it('says what happened for each kind and source', () => {
    expect(checkpointToast(stone('w'), 'activated')).toBe('Checkpoint set: waystone');
    expect(checkpointToast(fire('c'), 'activated')).toBe('Checkpoint set: your campfire');
    expect(checkpointToast(fire('c'), 'placed')).toBe('Checkpoint set: your new campfire');
  });
  it('has copy for every checkpoint reject reason', () => {
    for (const r of ['NOT_A_CHECKPOINT', 'NOT_YOUR_CAMPFIRE', 'ALREADY_ACTIVE'] as const) expect(CHECKPOINT_REJECT_TEXT[r]).toBeTruthy();
  });
});

describe('respawnDescription', () => {
  it('names the place and adds the island only when it differs', () => {
    expect(respawnDescription(spawn, 'island_0', name)).toBe('the shore');
    expect(respawnDescription(stone('w'), 'island_0', name)).toBe('your waystone');
    expect(respawnDescription(fire('c', 'island_1'), 'island_0', name)).toBe('your campfire on Cinder Reach');
    expect(respawnDescription(undefined, 'island_0', name)).toBe('the shore');
  });
});

describe('checkpointOnMap', () => {
  const input = { viewedIslandId: 'island_0', spawnTile: { tx: 5, ty: 6 }, waystones: [{ id: 'w1', tile: { tx: 10, ty: 11 } }], campfires: [{ id: 'c1', tile: { tx: 20, ty: 21 } }] };
  it('puts the badge on the spawn, waystone or campfire it belongs to', () => {
    expect(checkpointOnMap(spawn, input, name).marker).toEqual({ anchor: 'spawn', tile: { tx: 5, ty: 6 } });
    expect(checkpointOnMap(stone('w1'), input, name).marker).toEqual({ anchor: 'waystone', tile: { tx: 10, ty: 11 } });
    expect(checkpointOnMap(fire('c1'), input, name).marker).toEqual({ anchor: 'campfire', tile: { tx: 20, ty: 21 } });
  });
  it('shows no badge and names the island when the checkpoint is elsewhere', () => {
    const view = checkpointOnMap(stone('w9', 'island_1'), input, name);
    expect(view.marker).toBeNull();
    expect(view.elsewhere).toBe('Cinder Reach');
    expect(checkpointMapSummary(view)).toBe('Your checkpoint is on Cinder Reach.');
  });
  it('shows no badge for an entity that is gone', () => {
    const view = checkpointOnMap(fire('gone'), input, name);
    expect(view.marker).toBeNull();
    expect(checkpointMapSummary(view)).toBe('');
  });
  it('summarises a local marker in words', () => {
    expect(checkpointMapSummary(checkpointOnMap(stone('w1'), input, name))).toBe('Checkpoint: a waystone.');
  });
});

describe('glowAlpha', () => {
  it('pulses within 0.75..1 and is steady when reduced', () => {
    for (let t = 0; t < 5000; t += 137) {
      const a = glowAlpha(t, false);
      expect(a).toBeGreaterThanOrEqual(0.75);
      expect(a).toBeLessThanOrEqual(1);
      expect(glowAlpha(t, true)).toBe(1);
    }
  });
});
