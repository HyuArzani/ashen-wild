import { CYCLE_SECONDS, tileCenter, type BossContent, type BossWorldState, type IslandBossSites, type Vec2 } from '@ashen/game-core';
import { BOSS_BY_ID, BOSS_RULES, CATALOGUE, ISLAND_TEMPLATE_BY_ID, POI_BY_ID, bossOfRelic, guardianForTemplate, type BossId, type IslandTemplateId } from '@ashen/game-data';
import { PASSABLE, TERRAIN_TILES, createRng, deriveSeed, type GeneratedIsland, type IslandPlan } from '@ashen/worldgen';

/**
 * M14 world boss roll (D1, D10): one guardian per island (its biome's), one roaming boss per island from those its template can host,
 * first due 2-3 days after `nowClockSeconds`, and the Warden's unique weapon. Deterministic per seed on its own stream
 * (`deriveSeed(seed, 'bosses')`), so no GENERATOR_VERSION bump. Migrated v4 worlds roll it on load from their current clock.
 */

const has = <T extends object>(table: T, id: string): id is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(table, id);

/** The catalogue's bosses through game-core's structural BossContent. */
export const catalogueBossContent: BossContent = {
  boss: (id) => (has(BOSS_BY_ID, id) ? BOSS_BY_ID[id] : undefined),
  bossOfRelic: (itemId) => bossOfRelic(itemId),
  bossRules: BOSS_RULES,
};

/**
 * Roaming bosses an island can host. ASSUMPTION: eligibility reads the island TEMPLATE (rolled before the island is generated):
 * ruins = the template lists a ruin POI; shoreline = every island (all are surrounded by water).
 */
export function roamingCandidates(templateId: IslandTemplateId): BossId[] {
  const pois = ISLAND_TEMPLATE_BY_ID[templateId].poiIds as readonly string[];
  const ruins = BOSS_RULES.ruinPoiIds.some((id) => pois.includes(id));
  return CATALOGUE.bosses.filter((b) => b.kind === 'roaming' && b.roaming !== null && (b.roaming.habitat !== 'ruins' || ruins)).map((b) => b.id);
}

export function rollBossWorld(seed: number, plan: IslandPlan, nowClockSeconds: number): BossWorldState {
  const rng = createRng(deriveSeed(seed, 'bosses'));
  const finalIslandId = plan.length >= 3 ? (plan[plan.length - 1]?.islandId ?? null) : null;
  const { min, max } = BOSS_RULES.roamingFirstDueDays;
  const roaming = plan.flatMap((p) => {
    const candidates = roamingCandidates(p.templateId);
    const bossId = candidates[Math.floor(rng.next() * candidates.length)];
    const due = nowClockSeconds + (min + rng.next() * (max - min)) * CYCLE_SECONDS;
    return bossId ? [{ islandId: p.islandId, bossId, nextDueAt: due, activeEntityId: null }] : [];
  });
  const pool = BOSS_BY_ID.ashen_warden.uniqueWeaponPool;
  const wardenWeaponId = pool[Math.floor(rng.next() * pool.length)] ?? pool[0] ?? 'ash_brand';
  return {
    guardians: plan.map((p) => ({ islandId: p.islandId, bossId: guardianForTemplate(p.templateId), defeatedAt: null, relicClaimed: false })),
    roaming,
    deliveredRelicIds: [],
    gateOpen: false,
    wardenDefeated: false,
    wardenWeaponId,
    finalIslandId,
  };
}

/** ASSUMPTION: at most this many shoreline points are kept per island (every few tiles), enough to spread spawns. */
const MAX_SHORE_POINTS = 240;

/** Lair centre, Final Gate and roaming habitats from worldgen output; undefined below generator v3 (legacy islands host no bosses). */
export function islandBossSitesFor(generated: GeneratedIsland): IslandBossSites | undefined {
  const { terrain, metadata } = generated;
  if (metadata.generatorVersion < 3) return undefined;
  const lair = metadata.pois.find((p) => p.poiId === 'boss_lair');
  let lairCenter: Vec2 | null = null;
  if (lair) {
    const { width, height } = POI_BY_ID[lair.poiId].footprintTiles;
    lairCenter = tileCenter(lair.origin.tx + Math.floor(width / 2), lair.origin.ty + Math.floor(height / 2));
  }
  const gatePoi = metadata.isFinal === true ? metadata.pois.find((p) => p.poiId === 'final_gate') : undefined;
  const ruinIds = BOSS_RULES.ruinPoiIds as readonly string[];
  const ruinPoints = metadata.pois.filter((p) => ruinIds.includes(p.poiId)).map((p) => tileCenter(p.interactTile.tx, p.interactTile.ty));
  const name = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= terrain.widthTiles || ty >= terrain.heightTiles ? 'deep_water' : (TERRAIN_TILES[terrain.tiles[ty * terrain.widthTiles + tx] ?? 0] ?? 'deep_water'));
  const shore: Vec2[] = [];
  for (let ty = 0; ty < terrain.heightTiles; ty += 1) {
    for (let tx = 0; tx < terrain.widthTiles; tx += 1) {
      if (!PASSABLE[name(tx, ty)] || name(tx, ty).endsWith('water')) continue;
      if ([name(tx + 1, ty), name(tx - 1, ty), name(tx, ty + 1), name(tx, ty - 1)].some((n) => n.endsWith('water'))) shore.push(tileCenter(tx, ty));
    }
  }
  const stride = Math.max(1, Math.ceil(shore.length / MAX_SHORE_POINTS));
  return {
    lairCenter,
    gate: gatePoi ? { poiId: gatePoi.id, point: tileCenter(gatePoi.interactTile.tx, gatePoi.interactTile.ty) } : null,
    shorePoints: shore.filter((_, i) => i % stride === 0),
    ruinPoints,
  };
}
