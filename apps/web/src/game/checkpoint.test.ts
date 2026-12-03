import { describe, expect, it } from 'vitest';
import type { Checkpoint } from '@ashen/game-core';
import { CHECKPOINT_REJECT_TEXT, WAYSTONE_PROMPT, campfireOffer, checkpointMapSummary, checkpointOnMap, checkpointToast, glowAlpha, glowingWaystoneId, isActiveCheckpoint, respawnDescription, waystonePromptText } from './checkpoint';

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

describe('waystonePromptText', () => {
  it('offers a waystone that is not active', () => {
    expect(waystonePromptText('w1', spawn)).toBe(WAYSTONE_PROMPT);
    expect(waystonePromptText('w1', stone('w2'))).toBe(WAYSTONE_PROMPT);
  });
  it('offers nothing on the active waystone', () => {
    expect(waystonePromptText('w1', stone('w1'))).toBeNull();
  });
  it('isActiveCheckpoint ignores spawn', () => {
    expect(isActiveCheckpoint(spawn, 'x')).toBe(false);
    expect(isActiveCheckpoint(stone('x'), 'x')).toBe(true);
  });
});

describe('campfireOffer', () => {
  const me = { id: 'p1', position: { x: 0, y: 0 } };
  const fireAt = (id: string, x: number, owner = 'p1') => ({ id, ownerPlayerId: owner, center: { x, y: 0 } });
  it('offers your campfire in reach and says whether it can be set yet', () => {
    expect(campfireOffer([fireAt('c1', 30)], me, spawn, 76, 48)).toEqual({ entityId: 'c1', state: 'set' });
    expect(campfireOffer([fireAt('c1', 60)], me, spawn, 76, 48)).toEqual({ entityId: 'c1', state: 'far' });
  });
  it('says active when it already holds the checkpoint', () => {
    expect(campfireOffer([fireAt('c1', 30)], me, fire('c1'), 76, 48)).toEqual({ entityId: 'c1', state: 'active' });
  });
  it('ignores other players campfires and ones out of reach', () => {
    expect(campfireOffer([fireAt('c1', 30, 'p2')], me, spawn, 76, 48)).toBeNull();
    expect(campfireOffer([fireAt('c1', 200)], me, spawn, 76, 48)).toBeNull();
  });
  it('picks the nearest of your campfires', () => {
    expect(campfireOffer([fireAt('far', 60), fireAt('near', 20)], me, spawn, 76, 48)?.entityId).toBe('near');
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
