import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countItem } from '@ashen/game-core';
import { generateIsland } from '@ashen/worldgen';
import { SAVE_SCHEMA_VERSION, identityMigration, migrateV3ToV4, migrateV4ToV5, migrateWorldSave, runMigrationChain, type Migration } from './save';
import { applyWorldSave } from './sim-save';
import { WorldHost, catalogueContent, islandSimFor } from './world-host';

/**
 * Scenario 14: a persisted schema-version-1 single-island save (fixture
 * written by the solo client for seed 12345) survives migration and load
 * with inventory, structures and discovered map intact.
 */
const fixtureRaw = (): unknown => JSON.parse(readFileSync(new URL('./fixtures/world-save-v1.json', import.meta.url), 'utf8'));

describe('scenario 14: save migration preserves the world', () => {
  it('fixture is a schema-version-1 document that migrates without change', () => {
    const raw = fixtureRaw() as { schemaVersion: number };
    expect(raw.schemaVersion).toBe(1);
    const result = migrateWorldSave(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migratedFrom).toBe(1);
    expect(result.save.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    // M11: pre-checkpoint players start at their island's spawn
    expect(result.save.players.every((pl) => pl.state.checkpoint.kind === 'spawn' && pl.state.checkpoint.entityId === null && pl.state.checkpoint.islandId === pl.state.respawnPoint.islandId)).toBe(true);

    const player = result.save.players[0];
    expect(player?.state.inventory.slots.slice(0, 4)).toEqual([
      { itemId: 'field_knife', quantity: 1, durability: 55 },
      { itemId: 'berry', quantity: 7 },
      { itemId: 'plant_fiber', quantity: 3 },
      { itemId: 'workbench_kit', quantity: 1 },
    ]);
    expect(player?.state.inventory.hotbar).toEqual([0, 1, null, null, null]);
    expect(player?.milestoneIds).toEqual(['first_gather', 'first_craft']);

    const island = result.save.islands[0];
    expect(island?.structures.map((s) => s.structureId)).toEqual(['campfire', 'storage_box']);
    expect(island?.structures[1]?.storage?.[0]).toEqual({ itemId: 'wood_log', quantity: 5 });
    expect(island?.resourceNodes).toHaveLength(1);
    expect(island?.resourceNodes[0]?.harvestsRemaining).toBe(0);

    const discovery = result.save.discovery[0];
    expect(discovery?.islandId).toBe('island_0');
    expect(discovery?.discoveredBits).toBe((fixtureRaw() as { discovery: { discoveredBits: string }[] }).discovery[0]?.discoveredBits);
    expect(result.save.activeCamp).toEqual({ islandId: 'island_0', structureEntityId: 'island_0:structure:7' });
  });

  it('applyWorldSave rebuilds the simulation from the migrated save', () => {
    const migrated = migrateWorldSave(fixtureRaw());
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    const world = applyWorldSave({
      save: migrated.save,
      content: catalogueContent,
      knownIslandIds: ['island_0'],
      // regenerate exactly as the host does for a saved island: at the island's own generator version, never below 2
      createIsland: (metadata) => {
        const result = generateIsland({ worldSeed: 12345, islandId: metadata.islandId, templateId: metadata.templateId, generatorVersion: Math.max(2, metadata.generatorVersion) });
        return result.ok ? islandSimFor(result.island, catalogueContent) : null;
      },
    });
    const sim = world.islands['island_0'];
    expect(sim).toBeDefined();
    if (!sim) return;
    const player = sim.players['p1'];
    expect(player).toBeDefined();
    if (!player) return;
    expect(countItem(player.inventory, 'berry')).toBe(7);
    expect(countItem(player.inventory, 'workbench_kit')).toBe(1);
    expect(player.vitals).toEqual({ health: 72, hunger: 55, stamina: 100 });
    expect(player.skillPoints).toBe(1);
    expect(player.milestoneIds).toContain('first_craft');
    expect(Object.keys(sim.structures).sort()).toEqual(['island_0:structure:7', 'island_0:structure:8']);
    expect(sim.structures['island_0:structure:8']?.storage?.[0]).toEqual({ itemId: 'wood_log', quantity: 5 });
    expect(sim.nodes['island_0:node:350']?.harvestsRemaining).toBe(0);
    expect(sim.nodes['island_0:node:350']?.regrowAtWorldSeconds).toBe(400);
    expect(sim.nextSerial).toBeGreaterThanOrEqual(9);
    expect(sim.clock).toEqual({ day: 1, secondsIntoCycle: 300 });
    // the same path the solo client and server take
    const viaHost = new WorldHost({ seed: 12345, startTemplateId: 'hearth_isle', save: migrated.save });
    expect(countItem(viaHost.player('p1')?.inventory ?? { slots: [], hotbar: [] }, 'berry')).toBe(7);
  });
});

describe('migration chain', () => {
  const rename: Migration = (raw) => {
    const { weather, ...rest } = raw;
    return { ...rest, sky: weather };
  };

  it('upgrades older versions through every step in order', () => {
    const chain = { 1: identityMigration, 2: rename };
    const result = runMigrationChain(fixtureRaw(), chain, 3);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.from).toBe(1);
    expect(result.doc.schemaVersion).toBe(3);
    expect(result.doc.sky).toBe('clear');
    expect('weather' in result.doc).toBe(false);
  });

  it('an identity step without the matching schema change is rejected by validation', () => {
    // the current schema needs checkpoints, so an identity 1 -> 2 step cannot produce a valid v2 document
    const result = migrateWorldSave(fixtureRaw(), { migrations: { 1: identityMigration, 2: identityMigration, 3: migrateV3ToV4, 4: migrateV4ToV5 } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/checkpoint/);
    const chained = runMigrationChain(fixtureRaw(), { 1: identityMigration }, 2);
    expect(chained.ok && chained.doc.schemaVersion).toBe(2);
  });

  it('rejects unknown future versions and gaps in the chain', () => {
    const future = { ...(fixtureRaw() as Record<string, unknown>), schemaVersion: SAVE_SCHEMA_VERSION + 1 };
    const r1 = migrateWorldSave(future);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error).toMatch(/newer than supported/);
    const gap = runMigrationChain(fixtureRaw(), { 2: rename }, 3);
    expect(gap.ok).toBe(false);
    if (!gap.ok) expect(gap.error).toMatch(/no migration from schemaVersion 1/);
    expect(runMigrationChain({ schemaVersion: 0 }, {}, 1).ok).toBe(false);
  });

  it('the fixture is an older schema version and migrates to the current one', () => {
    const raw = fixtureRaw() as { schemaVersion: number };
    expect(raw.schemaVersion).toBeLessThan(SAVE_SCHEMA_VERSION);
  });

  it('migrates a version-2 save (M11 shape, no transferKeys) to 3 with empty transfer keys', () => {
    const v3 = migrateWorldSave(fixtureRaw());
    expect(v3.ok).toBe(true);
    if (!v3.ok) return;
    const v2 = { ...v3.save, schemaVersion: 2, players: v3.save.players.map(({ transferKeys: _drop, ...p }) => p) };
    const result = migrateWorldSave(v2);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migratedFrom).toBe(2);
    expect(result.save.schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    expect(result.save.players.every((p) => p.transferKeys.length === 0)).toBe(true);
  });

  it('M13: a version-3 save gets the legacy two-island plan and keeps loading and regenerating as before', () => {
    const current = migrateWorldSave(fixtureRaw());
    expect(current.ok).toBe(true);
    if (!current.ok) return;
    const { islandPlan: _plan, finalDockUnlocked: _unlocked, ...rest } = current.save;
    const v3 = { ...rest, schemaVersion: 3 };
    const result = migrateWorldSave(JSON.parse(JSON.stringify(v3)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.migratedFrom).toBe(3);
    expect(result.save.islandPlan).toEqual([
      { islandId: 'island_0', templateId: 'hearth_isle' },
      { islandId: 'island_1', templateId: 'greenveil_isle' },
    ]);
    expect(result.save.finalDockUnlocked).toBe(true);
    // the template of a saved island wins over the legacy default (a solo world forced onto another start template)
    const forced = JSON.parse(JSON.stringify(v3)) as { islands: { metadata: { templateId: string } }[] };
    if (forced.islands[0]) forced.islands[0].metadata.templateId = 'murkmire_isle';
    const forcedResult = migrateWorldSave(forced);
    expect(forcedResult.ok && forcedResult.save.islandPlan[0]).toEqual({ islandId: 'island_0', templateId: 'murkmire_isle' });
    // the host keeps the saved plan and never locks a legacy world's second island, even with the final-dock gate on
    const host = new WorldHost({ seed: 12345, save: result.save, finalDockGate: true });
    expect(host.islandPlan).toEqual(result.save.islandPlan);
    expect(host.world.knownIslandIds).toEqual(['island_0', 'island_1']);
    expect(host.world.lockedIslandIds).toEqual([]);
    expect(host.finalIslandId).toBeNull();
  });
});
