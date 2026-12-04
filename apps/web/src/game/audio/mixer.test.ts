import { describe, expect, it } from 'vitest';
import type { SimEvent } from '@ashen/game-core';
import type { GameEvent } from '../runtime';
import { THROTTLE_MS, ambienceProfile, channelGain, createThrottle, cueForEvent, dangerSignal, isDiscovery, nextMusicState, shouldSuspend } from './mixer';

const audio = { master: 0.5, music: 0.6, ambience: 0.7, effects: 0.9 };

const sim = (event: SimEvent, self = true): GameEvent => ({ kind: 'sim', event, self });

describe('channelGain', () => {
  it('multiplies master by the channel slider', () => {
    expect(channelGain(audio, 'music')).toBeCloseTo(0.3);
    expect(channelGain(audio, 'effects')).toBeCloseTo(0.45);
  });
  it('clamps out-of-range and non-finite values', () => {
    expect(channelGain({ ...audio, master: 2 }, 'ambience')).toBeCloseTo(0.7);
    expect(channelGain({ ...audio, effects: Number.NaN }, 'effects')).toBe(0);
  });
  it('suspends only when master is zero', () => {
    expect(shouldSuspend(audio)).toBe(false);
    expect(shouldSuspend({ ...audio, master: 0 })).toBe(true);
  });
});

describe('nextMusicState', () => {
  it('follows the clock when calm', () => {
    expect(nextMusicState('dawn', false)).toBe('exploration');
    expect(nextMusicState('day', false)).toBe('exploration');
    expect(nextMusicState('dusk', false)).toBe('dusk');
    expect(nextMusicState('night', false)).toBe('night');
  });
  it('danger forces the night layer at any phase', () => {
    expect(nextMusicState('day', true)).toBe('night');
    expect(nextMusicState('dusk', true)).toBe('night');
  });
});

describe('createThrottle', () => {
  it('blocks repeats inside the cooldown and allows after it', () => {
    const allow = createThrottle({ ...THROTTLE_MS, gather: 90 });
    expect(allow('gather', 0)).toBe(true);
    expect(allow('gather', 50)).toBe(false);
    expect(allow('gather', 89)).toBe(false);
    expect(allow('gather', 90)).toBe(true);
  });
  it('tracks sounds independently', () => {
    const allow = createThrottle();
    expect(allow('gather', 0)).toBe(true);
    expect(allow('craft', 0)).toBe(true);
    expect(allow('gather', 10)).toBe(false);
  });
});

describe('cueForEvent', () => {
  it('maps own feedback events to cues', () => {
    expect(cueForEvent(sim({ type: 'node:harvested', playerId: 'p', nodeEntityId: 'n', granted: [], depleted: false, node: {} as never }))).toEqual({ sound: 'gather', gain: 1 });
    expect(cueForEvent(sim({ type: 'node:harvested', playerId: 'p', nodeEntityId: 'n', granted: [], depleted: true, node: {} as never }))?.sound).toBe('gather_deplete');
    expect(cueForEvent(sim({ type: 'craft:completed', playerId: 'p', recipeId: 'r', output: { itemId: 'x', quantity: 1 } }))?.sound).toBe('craft');
    expect(cueForEvent(sim({ type: 'command:rejected', playerId: 'p', commandId: 'c', reason: 'OUT_OF_RANGE' }))?.sound).toBe('invalid');
    expect(cueForEvent(sim({ type: 'player:damaged', playerId: 'p', amount: 5, sourceEntityId: 'e' }))?.sound).toBe('damage');
    expect(cueForEvent(sim({ type: 'hazard:damaged', playerId: 'p', hazardId: 'poison_pool', hazardEntityId: 'island_1:hazard:0', amount: 2 }))?.sound).toBe('damage');
    // a hazard hurts but is not combat: it never raises the danger music
    expect(dangerSignal(sim({ type: 'hazard:damaged', playerId: 'p', hazardId: 'heat_vent', hazardEntityId: 'island_2:hazard:1', amount: 12 }))).toBeNull();
    expect(cueForEvent(sim({ type: 'player:starving', playerId: 'p' }))?.sound).toBe('starving');
    expect(cueForEvent(sim({ type: 'player:attacked', playerId: 'p', facing: 's', hitEntityIds: ['e'] }))?.sound).toBe('hit');
    expect(cueForEvent(sim({ type: 'player:attacked', playerId: 'p', facing: 's', hitEntityIds: [] }))?.sound).toBe('swing');
    expect(cueForEvent(sim({ type: 'enemy:telegraph', enemyEntityId: 'e', attack: 'charge', durationSeconds: 0.6 }))?.sound).toBe('telegraph');
    expect(cueForEvent(sim({ type: 'clock:phase', phase: 'dusk' }))?.sound).toBe('dusk_bell');
    expect(cueForEvent(sim({ type: 'clock:phase', phase: 'day' }))).toBeNull();
  });
  it('silences duplicate-command rejections', () => {
    expect(cueForEvent(sim({ type: 'command:rejected', playerId: 'p', commandId: 'c', reason: 'DUPLICATE_COMMAND' }))).toBeNull();
  });
  it('plays remote players quieter or not at all', () => {
    const remoteGather = cueForEvent(sim({ type: 'node:harvested', playerId: 'q', nodeEntityId: 'n', granted: [], depleted: false, node: {} as never }, false));
    expect(remoteGather?.sound).toBe('gather');
    expect(remoteGather?.gain).toBeLessThan(0.5);
    expect(cueForEvent(sim({ type: 'command:rejected', playerId: 'q', commandId: 'c', reason: 'BUSY' }, false))).toBeNull();
    expect(cueForEvent(sim({ type: 'craft:completed', playerId: 'q', recipeId: 'r', output: { itemId: 'x', quantity: 1 } }, false))).toBeNull();
    expect(cueForEvent(sim({ type: 'player:died', playerId: 'q', cacheId: null }, false))).toBeNull();
  });
  it('maps ui and scene events', () => {
    expect(cueForEvent({ kind: 'ui', name: 'invalid' })?.sound).toBe('invalid');
    expect(cueForEvent({ kind: 'ui', name: 'open' })?.sound).toBe('ui_open');
    expect(cueForEvent({ kind: 'scene', name: 'travel' })?.sound).toBe('travel');
    expect(cueForEvent({ kind: 'scene', name: 'ready' })).toBeNull();
  });
});

describe('isDiscovery and dangerSignal', () => {
  it('flags own milestones, recipes and skills', () => {
    expect(isDiscovery(sim({ type: 'player:milestone', playerId: 'p', milestoneId: 'm', skillPoints: 1 }))).toBe(true);
    expect(isDiscovery(sim({ type: 'player:recipe_unlocked', playerId: 'p', recipeId: 'r' }))).toBe(true);
    expect(isDiscovery(sim({ type: 'player:recipe_unlocked', playerId: 'q', recipeId: 'r' }, false))).toBe(false);
    expect(isDiscovery({ kind: 'ui', name: 'open' })).toBe(false);
  });
  it('raises danger on enemy attacks and clears it when they die or retreat', () => {
    expect(dangerSignal(sim({ type: 'enemy:telegraph', enemyEntityId: 'e', attack: 'lunge', durationSeconds: 0.5 }))).toBe(true);
    expect(dangerSignal(sim({ type: 'player:damaged', playerId: 'p', amount: 1, sourceEntityId: 'e' }))).toBe(true);
    expect(dangerSignal(sim({ type: 'player:damaged', playerId: 'p', amount: 1, sourceEntityId: null }))).toBeNull();
    expect(dangerSignal(sim({ type: 'enemy:died', enemyEntityId: 'e', drops: [], byPlayerId: null, position: { x: 0, y: 0 } }))).toBe(false);
    expect(dangerSignal({ kind: 'ui', name: 'close' })).toBeNull();
  });
});

describe('ambienceProfile', () => {
  it('silences birds at night and crickets by day', () => {
    expect(ambienceProfile('temperate', 'day').crickets).toBe(0);
    expect(ambienceProfile('temperate', 'night').birds).toBe(0);
    expect(ambienceProfile('temperate', 'night').crickets).toBeGreaterThan(0);
  });
  it('varies by biome', () => {
    expect(ambienceProfile('woodland', 'day').birds).toBeGreaterThan(ambienceProfile('temperate', 'day').birds);
    expect(ambienceProfile('temperate', 'day').waves).toBeGreaterThan(ambienceProfile('woodland', 'day').waves);
  });
  it('tells the three new biomes apart from Hearth and from each other by what they add', () => {
    const hearth = ambienceProfile('temperate', 'night');
    const swamp = ambienceProfile('swamp', 'night');
    const frost = ambienceProfile('frost', 'night');
    const cinder = ambienceProfile('volcanic', 'night');
    expect(hearth.frogs + hearth.chimes + hearth.rumble + hearth.crackle).toBe(0);
    expect(swamp.frogs).toBeGreaterThan(0);
    expect(frost.chimes).toBeGreaterThan(0);
    expect(frost.wind).toBeGreaterThan(hearth.wind);
    expect(cinder.rumble).toBeGreaterThan(0);
    expect(cinder.crackle).toBeGreaterThan(0);
    // no two biomes share a mix
    const keys = new Set((['temperate', 'woodland', 'swamp', 'frost', 'volcanic'] as const).map((b) => JSON.stringify(ambienceProfile(b, 'day'))));
    expect(keys.size).toBe(5);
  });
  it('keeps the frozen and burning islands free of birdsong', () => {
    for (const phase of ['day', 'dusk', 'night', 'dawn'] as const) {
      expect(ambienceProfile('frost', phase).birds).toBe(0);
      expect(ambienceProfile('volcanic', phase).birds).toBe(0);
    }
  });
});

describe('boss music state (M14)', () => {
  it('outranks night, dusk and danger while a boss fight holds the player, and ends with it', () => {
    expect(nextMusicState('day', false, true)).toBe('boss');
    expect(nextMusicState('night', true, true)).toBe('boss');
    expect(nextMusicState('day', false, false)).toBe('exploration');
    expect(nextMusicState('night', false)).toBe('night');
  });
  it('gives boss telegraphs, phases and defeats their own cues', () => {
    expect(cueForEvent(sim({ type: 'boss:telegraph', bossEntityId: 'b', attack: { attackId: 'x', geometry: { shape: 'ring', centers: [{ x: 0, y: 0 }], radiusUnits: 1 }, telegraphStartsAt: 0, activeStartsAt: 1, activeEndsAt: 2, recoveryEndsAt: 3, hitTimes: [1] } }))?.sound).toBe('telegraph');
    expect(cueForEvent(sim({ type: 'boss:phase', bossEntityId: 'b', bossId: 'x', phase: 1, phaseCount: 2, staggerUntil: 2 }))?.sound).toBe('enemy_attack');
  });
});
