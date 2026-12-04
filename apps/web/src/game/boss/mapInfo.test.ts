import { describe, expect, it } from 'vitest';
import { CYCLE_SECONDS, type BossWorldView } from '@ashen/game-core';
import { mapBossInfo, respawnText } from './mapInfo';

const world: BossWorldView = {
  guardians: [
    { islandId: 'island_0', bossId: 'thornback_matriarch', alive: false, respawnsAt: CYCLE_SECONDS * 3, relicClaimed: true },
    { islandId: 'island_1', bossId: 'verdant_stalker', alive: true, respawnsAt: null, relicClaimed: false },
  ],
  roaming: [{ bossEntityId: 'r1', bossId: 'gloam_mother', islandId: 'island_1', center: { x: 320, y: 640 }, radiusUnits: 448 }],
  gate: { islandId: 'island_2', gateEntityId: 'g', requiredRelicIds: ['relic_thorn', 'relic_verdant'], deliveredRelicIds: ['relic_thorn'], open: false },
  wardenDefeated: false,
};

describe('map boss info', () => {
  it('gives a lair its guardian state and the time it returns', () => {
    const info = mapBossInfo(world, 'island_0', CYCLE_SECONDS * 2, 32);
    expect(info.guardian).toMatchObject({ bossId: 'thornback_matriarch', alive: false, respawnText: 'Returns in 1.0 days' });
    expect(info.roaming).toEqual([]);
    expect(info.gate).toBeNull();
  });

  it('lists roaming circles on their island in tiles', () => {
    const info = mapBossInfo(world, 'island_1', 0, 32);
    expect(info.roaming).toEqual([{ bossId: 'gloam_mother', name: 'Gloam Mother', tile: { tx: 10, ty: 20 }, radiusTiles: 14 }]);
    expect(info.guardian?.alive).toBe(true);
  });

  it('reports the gate only on its island, and is empty before the server sends anything', () => {
    expect(mapBossInfo(world, 'island_2', 0, 32).gate).toEqual({ open: false, delivered: 1, required: 2 });
    expect(mapBossInfo(null, 'island_2', 0, 32).gate).toBeNull();
    expect(respawnText(5, 10)).toBe('Stirring again');
    expect(respawnText(null, 10)).toBeNull();
  });
});
