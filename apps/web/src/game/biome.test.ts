import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ISLAND_BIOMES, ISLAND_TEMPLATE_BY_ID, ISLAND_TEMPLATE_IDS, type ResourceNodeId } from '@ashen/game-data';
import { TERRAIN_TILES } from '@ashen/worldgen';
import { ASSET_MANIFEST, MAP_ICON_MANIFEST, STATUS_ICON_URL, TEX } from './assets';
import { BIOME_GROUND_TILES, GROUND_SETS, GROUND_SET_BY_BIOME, TREE_SKIN_BY_BIOME, ambientHazards, artContextFor, assetNeeded, biomeOfTemplate, groundSetFor, treeSkinFor, ventTiming, type IslandArtContext } from './biome';

const ctx = (over: Partial<IslandArtContext> = {}): IslandArtContext => ({ biome: 'temperate', hazardIds: [], nodeIds: new Set(), placedHazardIds: new Set(), poiIds: new Set(), ...over });
const loaded = (c: IslandArtContext): string[] => Object.entries(ASSET_MANIFEST).filter(([, e]) => assetNeeded(e.scope, c)).map(([k]) => k);

describe('biome to art set', () => {
  it('covers every biome and keeps temperate and woodland on the original set and skin', () => {
    for (const b of ISLAND_BIOMES) {
      expect(GROUND_SETS).toContain(groundSetFor(b));
      expect(treeSkinFor(b)).toBeDefined();
    }
    expect(GROUND_SET_BY_BIOME.temperate).toBe('base');
    expect(GROUND_SET_BY_BIOME.woodland).toBe('base');
    expect(TREE_SKIN_BY_BIOME.temperate).toBe('ash');
    expect(TREE_SKIN_BY_BIOME.woodland).toBe('ash');
  });
  it('gives swamp, frost and volcanic their own set and tree skin', () => {
    expect(groundSetFor('swamp')).toBe('murk');
    expect(groundSetFor('frost')).toBe('frost');
    expect(groundSetFor('volcanic')).toBe('cinder');
    expect(treeSkinFor('swamp')).toBe('mangrove');
    expect(treeSkinFor('frost')).toBe('frost_pine');
    expect(treeSkinFor('volcanic')).toBe('charred');
  });
  it('reads the biome from every template and never leaves one unmapped', () => {
    for (const id of ISLAND_TEMPLATE_IDS) expect(biomeOfTemplate(id)).toBe(ISLAND_TEMPLATE_BY_ID[id].biome);
    expect(new Set(ISLAND_TEMPLATE_IDS.map(biomeOfTemplate))).toEqual(new Set(ISLAND_BIOMES));
  });
});

describe('texture keys', () => {
  it('keeps the original keys for the base set and suffixes the others', () => {
    expect(TEX.tile('grass')).toBe('tile_grass');
    expect(TEX.tile('grass', 'murk')).toBe('tile_grass_murk');
    expect(TEX.terrainSet('base')).toBe('terrain_tiles');
    expect(TEX.terrainSet('cinder')).toBe('terrain_tiles_cinder');
    expect(TEX.tree('ash')).toBe(TEX.node('young_tree'));
    expect(TEX.tree('ash', true)).toBe(TEX.nodeDepleted('young_tree'));
    expect(TEX.tree('frost_pine', true)).toBe('tree_frost_pine_depleted');
  });
  it('has a ground texture for every tile class in every set', () => {
    for (const set of GROUND_SETS) for (const tile of BIOME_GROUND_TILES) expect(ASSET_MANIFEST[TEX.tile(tile, set)], `${tile}/${set}`).toBeDefined();
    // water is shared: one texture each, whatever the biome
    for (const tile of TERRAIN_TILES) if (!(BIOME_GROUND_TILES as readonly string[]).includes(tile)) expect(ASSET_MANIFEST[TEX.tile(tile)], tile).toBeDefined();
  });
});

describe('lazy asset scopes', () => {
  it('loads only the current ground set and tree skin', () => {
    const swamp = loaded(ctx({ biome: 'swamp' }));
    expect(swamp).toContain(TEX.tile('grass', 'murk'));
    expect(swamp).toContain(TEX.tree('mangrove'));
    expect(swamp).not.toContain(TEX.tile('grass'));
    expect(swamp).not.toContain(TEX.tile('grass', 'frost'));
    expect(swamp).not.toContain(TEX.tree('ash'));
    // shared water always loads
    expect(swamp).toContain(TEX.tile('deep_water'));
    const hearth = loaded(ctx());
    expect(hearth).toContain(TEX.tile('grass'));
    expect(hearth).not.toContain(TEX.tile('grass', 'murk'));
  });
  it('loads a biome node, hazard or POI only when the island has it', () => {
    const bare = loaded(ctx({ biome: 'swamp' }));
    expect(bare).not.toContain(TEX.node('reed_bed'));
    expect(bare).not.toContain(TEX.poisonPool);
    expect(bare).not.toContain(TEX.bossLair);
    const full = loaded(ctx({ biome: 'swamp', nodeIds: new Set<ResourceNodeId>(['reed_bed']), placedHazardIds: new Set(['poison_pool']), poiIds: new Set(['boss_lair']) }));
    expect(full).toContain(TEX.node('reed_bed'));
    expect(full).toContain(TEX.nodeDepleted('reed_bed'));
    expect(full).toContain(TEX.poisonPool);
    expect(full).toContain(TEX.bossLair);
    expect(full).not.toContain(TEX.finalGate);
    expect(full).not.toContain(TEX.ventDormant);
  });
  it('keeps the loaded set small for one island compared with the whole manifest', () => {
    expect(loaded(ctx()).length).toBeLessThan(Object.keys(ASSET_MANIFEST).length * 0.8);
  });
  it('builds the context from a generated island shape', () => {
    const c = artContextFor({ metadata: { templateId: 'murkmire_isle', hazards: [{ hazardId: 'poison_pool' }], pois: [{ poiId: 'boss_lair' }] }, resources: [{ nodeId: 'reed_bed' }, { nodeId: 'reed_bed' }] });
    expect(c.biome).toBe('swamp');
    expect([...c.nodeIds]).toEqual(['reed_bed']);
    expect(c.placedHazardIds.has('poison_pool')).toBe(true);
    expect(c.poiIds.has('boss_lair')).toBe(true);
    // a v1/v2 island has no hazards field
    expect(artContextFor({ metadata: { templateId: 'hearth_isle', pois: [] }, resources: [] }).placedHazardIds.size).toBe(0);
  });
});

describe('asset files', () => {
  const pub = join(__dirname, '..', '..', 'public');
  it('every manifest and icon URL points at a file that exists', () => {
    const urls = [...Object.values(ASSET_MANIFEST).map((e) => e.url), ...Object.values(MAP_ICON_MANIFEST).map((e) => e.url), ...Object.values(STATUS_ICON_URL)];
    const missing = urls.filter((u) => !existsSync(join(pub, u)));
    expect(missing).toEqual([]);
  });
  it('lists every biome ground tile', () => {
    expect(BIOME_GROUND_TILES).toEqual(['grass', 'forest_floor', 'rock', 'sand']);
  });
});

describe('hazard helpers', () => {
  it('reads ambient hazards from the template, not from placements', () => {
    expect(ambientHazards('frostglass_isle')).toEqual(['cold']);
    expect(ambientHazards('hearth_isle')).toEqual([]);
  });
  it('exposes the vent timing from the catalogue', () => {
    expect(ventTiming()).toEqual({ cycleSeconds: 6, telegraphSeconds: 1.2, burstSeconds: 0.5 });
  });
});

describe('boss art scopes (M14)', () => {
  it('loads a guardian costumes and zone art only on its island, and every first costume on the final island', () => {
    const own = loaded(ctx({ biome: 'frost' }));
    expect(own).toContain(TEX.boss('rime_colossus', 0));
    expect(own).toContain(TEX.boss('rime_colossus', 2));
    expect(own).toContain(TEX.zoneShard);
    expect(own).not.toContain(TEX.boss('ember_wyrm', 0));
    expect(own).not.toContain(TEX.boss('ashen_warden', 0));
    const fin = loaded(ctx({ biome: 'woodland', poiIds: new Set(['final_gate']) }));
    for (const id of ['thornback_matriarch', 'verdant_stalker', 'mire_hulk', 'rime_colossus', 'ember_wyrm']) expect(fin).toContain(TEX.boss(id, 0));
    expect(fin).toContain(TEX.boss('ashen_warden', 2));
    expect(fin).toContain(TEX.finalGateOpen);
    expect(fin).not.toContain(TEX.boss('rime_colossus', 1));
  });
  it('always loads the roaming bosses and the charred boar, and every manifest file exists', () => {
    const base = loaded(ctx());
    for (const id of ['gloam_mother', 'drowned_marauder', 'hollow_colossus']) expect(base).toContain(TEX.boss(id, 0));
    expect(base).toContain(TEX.enemy('charred_boar'));
    for (const [key, entry] of Object.entries(ASSET_MANIFEST)) {
      if (!key.startsWith('boss_') && !key.startsWith('fx_bz_') && !key.startsWith('relic_')) continue;
      expect(existsSync(join(__dirname, '../../public', entry.url)), entry.url).toBe(true);
    }
    for (const entry of Object.values(MAP_ICON_MANIFEST)) expect(existsSync(join(__dirname, '../../public', entry.url)), entry.url).toBe(true);
  });
});
