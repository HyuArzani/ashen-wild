import { describe, expect, it } from 'vitest';
import type { IslandMetadata } from '@ashen/worldgen';
import { SAVE_SCHEMA_VERSION, createNewWorldSave, migrateWorldSave, type WorldSave } from './save';

const starterIsland: IslandMetadata = {
  islandId: 'island_0',
  templateId: 'hearth_isle',
  generatorVersion: 1,
  widthTiles: 96,
  heightTiles: 96,
  spawnTile: { tx: 48, ty: 48 },
  dockTiles: [{ tx: 10, ty: 48 }],
  attempt: 0,
  pois: [],
  enemyZones: [],
};

function fixture(): WorldSave {
  return createNewWorldSave({ id: 'w1', name: 'Test World', seed: 12345, hostUserId: 'u1', now: 1_700_000_000, starterIsland });
}

describe('world save schema', () => {
  it('creates a valid empty world at the current schema version', () => {
    const save = fixture();
    expect(save.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    const result = migrateWorldSave(JSON.parse(JSON.stringify(save)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.save).toEqual(save);
  });

  it('preserves inventory, structures and discovery through a round trip', () => {
    const save = fixture();
    save.islands[0]?.structures.push({ id: 'e1', structureId: 'campfire', ownerPlayerId: 'p1', tile: { tx: 50, ty: 50 }, rotation: 90 });
    save.discovery.push({ islandId: 'island_0', cellSizeTiles: 4, cellsWide: 24, cellsHigh: 24, discoveredBits: 'AAAA', discoveredPoiIds: [] });
    save.players.push({
      userId: 'u1',
      lastSeenAt: 1,
      milestoneIds: ['first_gather'],
      discoveredItemIds: ['primitive_axe'],
      discoveredPoiIds: [],
      transferKeys: [],
      state: {
        id: 'p1', userId: 'u1', characterId: 'rowan', displayName: 'R', islandId: 'island_0',
        position: { x: 1, y: 2 }, facing: 'n', vitals: { health: 80, hunger: 60, stamina: 100 }, lifeState: 'alive',
        inventory: { slots: [{ itemId: 'primitive_axe', quantity: 1, durability: 42 }], hotbar: [0] },
        equipment: { main_hand: null, body: null }, unlockedRecipeIds: [], unlockedSkillIds: [], skillPoints: 1,
        respawnPoint: { islandId: 'island_0', position: { x: 0, y: 0 } }, checkpoint: { islandId: 'island_0', kind: 'spawn', entityId: null }, deathCacheIds: [],
      },
    });
    const result = migrateWorldSave(JSON.parse(JSON.stringify(save)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.save).toEqual(save);
  });

  it('M13: stores the island plan and the final dock flag', () => {
    const save = fixture();
    expect(save.islandPlan).toEqual([
      { islandId: 'island_0', templateId: 'hearth_isle' },
      { islandId: 'island_1', templateId: 'greenveil_isle' },
    ]);
    expect(save.finalDockUnlocked).toBe(true);
    const bad = { ...JSON.parse(JSON.stringify(save)), islandPlan: [{ islandId: 'island_0', templateId: 'nowhere_isle' }, { islandId: 'island_1', templateId: 'greenveil_isle' }] };
    expect(migrateWorldSave(bad).ok).toBe(false);
  });

  it('rejects saves from a newer schema', () => {
    const result = migrateWorldSave({ ...fixture(), schemaVersion: SAVE_SCHEMA_VERSION + 1 });
    expect(result.ok).toBe(false);
  });

  it('rejects documents without a version and tampered values', () => {
    expect(migrateWorldSave({}).ok).toBe(false);
    expect(migrateWorldSave(null).ok).toBe(false);
    const tampered = fixture();
    tampered.clock.secondsIntoCycle = -5;
    expect(migrateWorldSave(tampered).ok).toBe(false);
  });
});
