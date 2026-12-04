import { describe, expect, it } from 'vitest';
import { ISLAND_TEMPLATE_BY_ID } from '@ashen/game-data';
import { generateIsland, islandSeeds, type GenerateIslandInput } from './island';
import { arenaRadiusOf } from './placement';
import { IslandMetadataSchema } from './types';
import { generateTerrain, reachableFrom, terrainAt } from './terrain';
import { validateIsland } from './validate';
import { createMapDiscovery, revealAround } from './discovery';
import { activeChunks, chunksInIsland } from './chunks';

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 13);

function mustGenerate(worldSeed: number, templateId: 'hearth_isle' | 'greenveil_isle') {
  const result = generateIsland({ worldSeed, islandId: 'island_0', templateId });
  if (!result.ok) throw new Error(`${templateId} seed ${worldSeed}: ${result.error} ${JSON.stringify(result.rejectedAttempts)}`);
  return result.island;
}

describe('island generation', () => {
  it('same seed and generator version produce an identical island (required scenario 1)', () => {
    const a = mustGenerate(12345, 'hearth_isle');
    const b = mustGenerate(12345, 'hearth_isle');
    expect(b.metadata).toEqual(a.metadata);
    expect(b.resources).toEqual(a.resources);
    expect(Array.from(b.terrain.tiles)).toEqual(Array.from(a.terrain.tiles));
  });

  it('different seeds produce different islands', () => {
    const a = mustGenerate(1, 'hearth_isle');
    const b = mustGenerate(2, 'hearth_isle');
    expect(Array.from(a.terrain.tiles)).not.toEqual(Array.from(b.terrain.tiles));
  });

  it('seed streams are independent and distinct', () => {
    const s = islandSeeds(99, 'island_0', 0);
    const values = [s.terrain, s.poi, s.resources, s.enemies, s.hazard];
    expect(new Set(values).size).toBe(5);
    expect(islandSeeds(99, 'island_1', 0).terrain).not.toBe(s.terrain);
    expect(islandSeeds(99, 'island_0', 1).terrain).not.toBe(s.terrain);
    const t1 = generateTerrain({ terrainSeed: s.terrain, widthTiles: 64, heightTiles: 64, landRadius: 0.68, forestAmount: 0.3, rockAmount: 0.08 });
    const t2 = generateTerrain({ terrainSeed: s.terrain, widthTiles: 64, heightTiles: 64, landRadius: 0.68, forestAmount: 0.3, rockAmount: 0.08 });
    expect(Array.from(t1.tiles)).toEqual(Array.from(t2.tiles));
  });

  it('rejects unsupported generator versions', () => {
    const result = generateIsland({ worldSeed: 1, islandId: 'island_0', templateId: 'hearth_isle', generatorVersion: 99 });
    expect(result.ok).toBe(false);
  });

  it.each(['hearth_isle', 'greenveil_isle'] as const)('%s: every seed yields a valid island with guaranteed resources (scenario 2)', (templateId) => {
    const template = ISLAND_TEMPLATE_BY_ID[templateId];
    for (const seed of SEEDS) {
      const island = mustGenerate(seed, templateId);
      expect(validateIsland(island), `seed ${seed}`).toEqual([]);
      expect(IslandMetadataSchema.safeParse(island.metadata).success).toBe(true);
      for (const req of template.guaranteedNodes) {
        expect(island.resources.filter((r) => r.nodeId === req.nodeId).length, `${seed} ${req.nodeId}`).toBeGreaterThanOrEqual(req.min);
      }
      expect(island.metadata.dockTiles.length).toBeGreaterThanOrEqual(2);
      expect(island.metadata.widthTiles % 32).toBe(0);
    }
  });

  it('starter island spawn is safe: passable, buildable camp area, no enemy zone inside the safe radius', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const { metadata, terrain } = mustGenerate(seed, 'hearth_isle');
      const { spawnTile } = metadata;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          expect(['grass', 'forest_floor']).toContain(terrainAt(terrain, spawnTile.tx + dx, spawnTile.ty + dy));
        }
      }
      for (const zone of metadata.enemyZones) {
        const d = Math.hypot(zone.center.tx - spawnTile.tx, zone.center.ty - spawnTile.ty);
        expect(d - zone.radiusTiles).toBeGreaterThanOrEqual(ISLAND_TEMPLATE_BY_ID.hearth_isle.spawnSafeRadiusTiles);
      }
    }
  });

  it('every placed node, POI and dock is reachable on foot from spawn', () => {
    const island = mustGenerate(777, 'greenveil_isle');
    const reach = reachableFrom(island.terrain, island.metadata.spawnTile);
    const at = (tx: number, ty: number): number => reach[ty * island.terrain.widthTiles + tx] ?? 0;
    for (const r of island.resources) expect(at(r.tile.tx, r.tile.ty)).toBe(1);
    for (const p of island.metadata.pois) expect(at(p.interactTile.tx, p.interactTile.ty)).toBe(1);
    for (const d of island.metadata.dockTiles) expect(at(d.tx, d.ty)).toBe(1);
  });

  it('node and POI ids are unique and deterministic', () => {
    const island = mustGenerate(31337, 'hearth_isle');
    const ids = [...island.resources.map((r) => r.id), ...island.metadata.pois.map((p) => p.id), ...island.metadata.enemyZones.map((z) => z.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(island.resources[0]?.id).toBe('island_0:node:0');
  });

  it('integrates with chunk activation and fog of war', () => {
    const { metadata } = mustGenerate(5, 'hearth_isle');
    const bounds = { widthTiles: metadata.widthTiles, heightTiles: metadata.heightTiles };
    expect(chunksInIsland(bounds).length).toBe((metadata.widthTiles / 32) * (metadata.heightTiles / 32));
    const active = activeChunks([metadata.spawnTile], bounds);
    expect(active.length).toBeGreaterThan(0);
    expect(active.length).toBeLessThanOrEqual(25);
    const fog = createMapDiscovery(metadata.islandId, bounds);
    const revealed = revealAround(fog, metadata.spawnTile, 12);
    expect(revealed.newlyRevealed).toBeGreaterThan(0);
    expect(revealAround(revealed.discovery, metadata.spawnTile, 12).discovery).toBe(revealed.discovery);
  });

  describe('M13 templates', () => {
    const TEMPLATE_SEEDS = SEEDS.slice(0, 15);
    const gen = (input: GenerateIslandInput) => {
      const result = generateIsland(input);
      if (!result.ok) throw new Error(`${input.templateId} seed ${input.worldSeed}: ${result.error} ${JSON.stringify(result.rejectedAttempts)}`);
      return result.island;
    };

    it.each(['hearth_isle', 'greenveil_isle', 'murkmire_isle', 'frostglass_isle', 'cinder_isle'] as const)('%s passes the generation validator with a clear boss lair on every seed', (templateId) => {
      const template = ISLAND_TEMPLATE_BY_ID[templateId];
      for (const worldSeed of TEMPLATE_SEEDS) {
        const island = gen({ worldSeed, islandId: 'island_1', templateId });
        expect(validateIsland(island), `seed ${worldSeed}`).toEqual([]);
        expect(IslandMetadataSchema.safeParse(island.metadata).success).toBe(true);
        expect(island.metadata.generatorVersion).toBe(3);
        expect(island.metadata.isFinal).toBe(false);
        expect(island.metadata.pois.filter((p) => p.poiId === 'boss_lair'), `seed ${worldSeed}`).toHaveLength(1);
        expect(island.metadata.pois.some((p) => p.poiId === 'final_gate')).toBe(false);
        for (const req of template.guaranteedNodes) expect(island.resources.filter((r) => r.nodeId === req.nodeId).length, `${worldSeed} ${req.nodeId}`).toBeGreaterThanOrEqual(req.min);
        expect(island.metadata.discoverableCells ?? 0).toBeGreaterThan(0);
        const lair = island.metadata.pois.find((p) => p.poiId === 'boss_lair');
        if (!lair) continue;
        expect(arenaRadiusOf('boss_lair')).toBe(14);
      }
    });

    it.each(['frostglass_isle', 'cinder_isle'] as const)('%s places exactly one final_gate when it is the final island', (templateId) => {
      for (const worldSeed of TEMPLATE_SEEDS) {
        const island = gen({ worldSeed, islandId: 'island_3', templateId, isFinal: true });
        expect(validateIsland(island), `seed ${worldSeed}`).toEqual([]);
        expect(island.metadata.isFinal).toBe(true);
        expect(island.metadata.pois.filter((p) => p.poiId === 'final_gate')).toHaveLength(1);
      }
    });

    it('islands saved at generator v1 or v2 regenerate without any M13 content', () => {
      const M13_NODES = new Set(['mushroom_cluster', 'reed_bed', 'bog_iron_deposit', 'frost_lichen_patch', 'ice_crystal_node', 'ember_ore_vein', 'obsidian_outcrop']);
      for (const generatorVersion of [1, 2]) {
        for (const templateId of ['hearth_isle', 'greenveil_isle'] as const) {
          const island = gen({ worldSeed: 12345, islandId: 'island_0', templateId, generatorVersion });
          expect(validateIsland(island)).toEqual([]);
          expect(island.metadata.pois.some((p) => p.poiId === 'boss_lair' || p.poiId === 'final_gate')).toBe(false);
          expect(island.resources.some((r) => M13_NODES.has(r.nodeId))).toBe(false);
          expect(island.metadata.discoverableCells ?? 0).toBe(0);
          expect(island.metadata.hazards ?? []).toEqual([]);
        }
      }
    });
  });

  it('generates a 128-tile island in reasonable time', () => {
    const start = performance.now();
    mustGenerate(4242, 'greenveil_isle');
    expect(performance.now() - start).toBeLessThan(2000);
  });
});
