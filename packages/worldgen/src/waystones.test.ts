import { describe, expect, it } from 'vitest';
import { ISLAND_TEMPLATE_IDS, POI_BY_ID } from '@ashen/game-data';
import { generateIsland } from './island';
import { WAYSTONE_DOCK_RADIUS_TILES } from './placement';
import { isBuildable, isPassable } from './terrain';

const SEEDS = Array.from({ length: 25 }, (_, i) => i * 7919 + 13);
const gen = (worldSeed: number, templateId: (typeof ISLAND_TEMPLATE_IDS)[number], generatorVersion?: number) => {
  const r = generateIsland({ worldSeed, islandId: 'island_3', templateId, generatorVersion });
  if (!r.ok) throw new Error(`${templateId} ${worldSeed}: ${r.error}`);
  return r.island;
};

describe('waystone placement (M11)', () => {
  it('places at least two per island with one near a dock, on every template and a spread of seeds', () => {
    for (const templateId of ISLAND_TEMPLATE_IDS) {
      for (const seed of SEEDS) {
        const { metadata, terrain } = gen(seed, templateId);
        const stones = metadata.pois.filter((p) => p.poiId === 'waystone');
        expect(stones.length, `${templateId} ${seed}`).toBeGreaterThanOrEqual(2);
        const centre = (o: { tx: number; ty: number }) => ({ tx: o.tx + 1, ty: o.ty + 1 });
        const nearDock = stones.some((s) => metadata.dockTiles.some((d) => Math.hypot(centre(s.origin).tx - d.tx, centre(s.origin).ty - d.ty) <= WAYSTONE_DOCK_RADIUS_TILES));
        expect(nearDock, `${templateId} ${seed} dock distance`).toBe(true);
        for (const s of stones) {
          expect(POI_BY_ID.waystone.footprintTiles).toEqual({ width: 2, height: 2 });
          for (let y = s.origin.ty; y < s.origin.ty + 2; y += 1) for (let x = s.origin.tx; x < s.origin.tx + 2; x += 1) expect(isPassable(terrain, x, y)).toBe(true);
          expect(isBuildable(terrain, s.interactTile.tx, s.interactTile.ty)).toBe(true);
        }
        expect(new Set(metadata.pois.map((p) => p.id)).size).toBe(metadata.pois.length);
      }
    }
  });

  it('a v1 island regenerates identically minus the waystones, so old islands keep their POI ids (idempotent top-up)', () => {
    for (const templateId of ISLAND_TEMPLATE_IDS) {
      for (const seed of SEEDS.slice(0, 8)) {
        const v1 = gen(seed, templateId, 1);
        const v2 = gen(seed, templateId, 2);
        expect(v1.metadata.pois.some((p) => p.poiId === 'waystone')).toBe(false);
        expect(v2.metadata.pois.slice(0, v1.metadata.pois.length)).toEqual(v1.metadata.pois);
        expect(v2.metadata.dockTiles).toEqual(v1.metadata.dockTiles);
        expect(v2.metadata.enemyZones).toEqual(v1.metadata.enemyZones);
        expect(v2.metadata.spawnTile).toEqual(v1.metadata.spawnTile);
        expect(v2.metadata.attempt).toBe(v1.metadata.attempt);
        expect(v2.resources).toEqual(v1.resources);
        expect(Array.from(v2.terrain.tiles)).toEqual(Array.from(v1.terrain.tiles));
        expect(gen(seed, templateId, 2).metadata).toEqual(v2.metadata);
      }
    }
  });
});
