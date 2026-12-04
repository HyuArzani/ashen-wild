import { describe, expect, it } from 'vitest';
import { HAZARD_BY_ID, ISLAND_TEMPLATE_BY_ID, POI_BY_ID, type PoiId } from '@ashen/game-data';
import { generateIsland, islandSeeds, type GenerateIslandInput } from './island';
import { arenaRadiusOf } from './placement';
import { IslandMetadataSchema } from './types';
import { generateTerrain, isBuildable, reachableFrom, terrainAt } from './terrain';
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
    // generation is deterministic, so the sweeps share islands
    const cache = new Map<string, ReturnType<typeof mustGen>>();
    const mustGen = (input: GenerateIslandInput) => {
      const result = generateIsland(input);
      if (!result.ok) throw new Error(`${input.templateId} seed ${input.worldSeed}: ${result.error} ${JSON.stringify(result.rejectedAttempts)}`);
      return result.island;
    };
    const gen = (input: GenerateIslandInput) => {
      const key = JSON.stringify(input);
      const hit = cache.get(key);
      if (hit) return hit;
      const made = mustGen(input);
      cache.set(key, made);
      return made;
    };

    const ALL = ['hearth_isle', 'greenveil_isle', 'murkmire_isle', 'frostglass_isle', 'cinder_isle'] as const;
    const SWEEP = Array.from({ length: 50 }, (_, i) => i * 104729 + 7);
    const centreOfPoi = (p: { poiId: PoiId; origin: { tx: number; ty: number } }) => {
      const { width, height } = POI_BY_ID[p.poiId].footprintTiles;
      return { tx: p.origin.tx + Math.floor(width / 2), ty: p.origin.ty + Math.floor(height / 2) };
    };

    it.each(ALL)('%s passes the validator on 50 seeds with a reachable boss lair and at least 2 waystones', (templateId) => {
      const template = ISLAND_TEMPLATE_BY_ID[templateId];
      for (const worldSeed of SWEEP) {
        const island = gen({ worldSeed, islandId: 'island_1', templateId });
        const { metadata } = island;
        expect(validateIsland(island), `seed ${worldSeed}`).toEqual([]);
        expect(IslandMetadataSchema.safeParse(metadata).success).toBe(true);
        expect(metadata.generatorVersion).toBe(3);
        expect(metadata.isFinal).toBe(false);
        expect(metadata.pois.some((p) => p.poiId === 'final_gate')).toBe(false);
        expect(metadata.pois.filter((p) => p.poiId === 'waystone').length, `seed ${worldSeed}`).toBeGreaterThanOrEqual(2);
        for (const req of template.guaranteedNodes) expect(island.resources.filter((r) => r.nodeId === req.nodeId).length, `${worldSeed} ${req.nodeId}`).toBeGreaterThanOrEqual(req.min);
        expect(metadata.discoverableCells ?? 0).toBeGreaterThan(0);

        const lairs = metadata.pois.filter((p) => p.poiId === 'boss_lair');
        expect(lairs, `seed ${worldSeed}`).toHaveLength(1);
        const lair = lairs[0];
        if (!lair) continue;
        const radius = arenaRadiusOf('boss_lair');
        expect(radius).toBe(14);
        const c = centreOfPoi(lair);
        const reach = reachableFrom(island.terrain, metadata.spawnTile);
        expect(reach[lair.interactTile.ty * island.terrain.widthTiles + lair.interactTile.tx], `lair reachable, seed ${worldSeed}`).toBe(1);
        // the arena disc is clear of nodes, other POIs, enemy zones, docks and the spawn camp
        for (const r of island.resources) expect(Math.hypot(r.tile.tx - c.tx, r.tile.ty - c.ty), `node in arena, seed ${worldSeed}`).toBeGreaterThan(radius);
        for (const z of metadata.enemyZones) expect(Math.hypot(z.center.tx - c.tx, z.center.ty - c.ty), `zone in arena, seed ${worldSeed}`).toBeGreaterThan(radius);
        for (const p of metadata.pois) if (p !== lair) expect(Math.hypot(centreOfPoi(p).tx - c.tx, centreOfPoi(p).ty - c.ty), `${p.poiId} in arena, seed ${worldSeed}`).toBeGreaterThan(radius);
        // far from the docks where the island allows it, never on top of them
        for (const d of metadata.dockTiles) expect(Math.hypot(d.tx - c.tx, d.ty - c.ty)).toBeGreaterThan(radius * 0.5);
        expect(Math.hypot(metadata.spawnTile.tx - c.tx, metadata.spawnTile.ty - c.ty)).toBeGreaterThan(template.spawnSafeRadiusTiles * 0.6);
      }
    });

    it.each(['frostglass_isle', 'cinder_isle'] as const)('%s places exactly one final_gate on 50 seeds when it is the final island, still with a lair and 2 waystones', (templateId) => {
      for (const worldSeed of SWEEP) {
        const island = gen({ worldSeed, islandId: 'island_3', templateId, isFinal: true });
        expect(validateIsland(island), `seed ${worldSeed}`).toEqual([]);
        expect(island.metadata.isFinal).toBe(true);
        expect(island.metadata.pois.filter((p) => p.poiId === 'final_gate')).toHaveLength(1);
        expect(island.metadata.pois.filter((p) => p.poiId === 'boss_lair')).toHaveLength(1);
        expect(island.metadata.pois.filter((p) => p.poiId === 'waystone').length).toBeGreaterThanOrEqual(2);
      }
    });

    it('places pools on Murkmire and vents on Cinder only, none elsewhere, deterministically from the hazard stream', () => {
      for (const templateId of ALL) {
        for (const worldSeed of SWEEP.slice(0, 20)) {
          const island = gen({ worldSeed, islandId: 'island_1', templateId });
          const hazards = island.metadata.hazards ?? [];
          const kinds = new Set(hazards.map((h) => h.hazardId));
          if (templateId === 'murkmire_isle') expect([...kinds]).toEqual(['poison_pool']);
          else if (templateId === 'cinder_isle') expect([...kinds]).toEqual(['heat_vent']);
          else expect(hazards).toEqual([]);
          for (const h of hazards) {
            expect(h.id).toMatch(/^island_1:hazard:\d+$/);
            expect(isBuildable(island.terrain, h.tile.tx, h.tile.ty)).toBe(true);
          }
          expect(mustGen({ worldSeed, islandId: 'island_1', templateId }).metadata.hazards).toEqual(island.metadata.hazards);
        }
      }
    });

    it('keeps hazards out of spawn, docks, POIs (waystones too), the lair arena and nodes, and apart from each other', () => {
      for (const templateId of ['murkmire_isle', 'cinder_isle'] as const) {
        const template = ISLAND_TEMPLATE_BY_ID[templateId];
        for (const worldSeed of SWEEP) {
          const island = gen({ worldSeed, islandId: 'island_2', templateId, isFinal: templateId === 'cinder_isle' });
          const { metadata } = island;
          const hazards = metadata.hazards ?? [];
          const def = HAZARD_BY_ID[template.hazardIds[0] ?? 'poison_pool'];
          if (def.kind !== 'ambient') expect(hazards.length, `seed ${worldSeed}`).toBeGreaterThanOrEqual(3);
          hazards.forEach((h, i) => {
            const r = h.radiusTiles;
            expect(Math.hypot(h.tile.tx - metadata.spawnTile.tx, h.tile.ty - metadata.spawnTile.ty)).toBeGreaterThanOrEqual(template.spawnSafeRadiusTiles + r);
            for (const d of metadata.dockTiles) expect(Math.hypot(h.tile.tx - d.tx, h.tile.ty - d.ty)).toBeGreaterThan(r + 1);
            for (const p of metadata.pois) {
              const { width, height } = POI_BY_ID[p.poiId].footprintTiles;
              for (let y = p.origin.ty; y < p.origin.ty + height; y += 1) for (let x = p.origin.tx; x < p.origin.tx + width; x += 1) expect(Math.hypot(x - h.tile.tx, y - h.tile.ty), `${p.poiId} under hazard, seed ${worldSeed}`).toBeGreaterThan(r);
              const radius = arenaRadiusOf(p.poiId);
              if (radius > 0) expect(Math.hypot(centreOfPoi(p).tx - h.tile.tx, centreOfPoi(p).ty - h.tile.ty)).toBeGreaterThan(radius + r);
            }
            for (const n of island.resources) expect(Math.hypot(n.tile.tx - h.tile.tx, n.tile.ty - h.tile.ty)).toBeGreaterThan(r);
            for (const o of hazards.slice(i + 1)) expect(Math.hypot(o.tile.tx - h.tile.tx, o.tile.ty - h.tile.ty)).toBeGreaterThan(r + o.radiusTiles);
          });
        }
      }
    });

    it.each([['murkmire_isle', 'poison_pool', 5, 8], ['cinder_isle', 'heat_vent', 6, 10]] as const)('%s reaches the documented %s count (%i to %i) on at least 90 percent of seeds and never drops below 3 (M13-05)', (templateId, hazardId, min, max) => {
      const counts = SWEEP.map((worldSeed) => (gen({ worldSeed, islandId: 'island_1', templateId }).metadata.hazards ?? []).filter((h) => h.hazardId === hazardId).length);
      expect(Math.min(...counts)).toBeGreaterThanOrEqual(3);
      expect(Math.max(...counts)).toBeLessThanOrEqual(max);
      expect(counts.filter((n) => n >= min).length / counts.length).toBeGreaterThanOrEqual(0.9);
    });

    it('the hazard seed stream is its own stream, distinct from every other stream of the island', () => {
      const seeds = islandSeeds(99, 'island_1', 0);
      const others = [seeds.terrain, seeds.poi, seeds.resources, seeds.enemies, seeds.island];
      expect(others).not.toContain(seeds.hazard);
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
