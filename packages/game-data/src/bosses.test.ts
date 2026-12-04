import { describe, expect, it } from 'vitest';
import { isPackable } from '@ashen/game-core';
import { BOSS_BY_ID, BOSS_RULES, CATALOGUE, CATALOGUE_VERSION, ENEMY_BY_ID, ITEM_BY_ID, RELIC_ITEM_IDS, bossOfRelic, guardianForTemplate, relicOfBoss, validateCatalogue } from './catalogue';
import { BOSS_ATTACK_IDS, BOSS_IDS, ISLAND_TEMPLATE_IDS } from './ids';
import { BossAttackSchema, MIN_TELEGRAPH_SECONDS } from './schemas';

describe('M14 boss catalogue', () => {
  it('is catalogue 3 with the pool-A roster and no problems', () => {
    expect(CATALOGUE_VERSION).toBe(3);
    expect(CATALOGUE.bosses.map((b) => b.id)).toEqual([...BOSS_IDS]);
    expect(CATALOGUE.bosses.filter((b) => b.kind === 'guardian')).toHaveLength(5);
    expect(CATALOGUE.bosses.filter((b) => b.kind === 'roaming').map((b) => b.id)).toEqual(['gloam_mother', 'drowned_marauder', 'hollow_colossus']);
    expect(CATALOGUE.bosses.filter((b) => b.kind === 'final').map((b) => b.id)).toEqual(['ashen_warden']);
    expect(validateCatalogue()).toEqual([]);
  });

  it('telegraphs every attack for at least 0.8 s, and the schema refuses less', () => {
    const all = CATALOGUE.bosses.flatMap((b) => b.attacks);
    expect(all.map((a) => a.id).sort()).toEqual([...BOSS_ATTACK_IDS].sort());
    for (const a of all) expect(a.telegraphSeconds).toBeGreaterThanOrEqual(MIN_TELEGRAPH_SECONDS);
    expect(MIN_TELEGRAPH_SECONDS).toBe(0.8);
    // gloam_mother Bite is 0.6 in 05 §13 and clamped (D4)
    expect(BOSS_BY_ID.gloam_mother.attacks.find((a) => a.id === 'gloam_bite')?.telegraphSeconds).toBe(0.8);
    const bite = BOSS_BY_ID.gloam_mother.attacks.find((a) => a.id === 'gloam_bite');
    expect(BossAttackSchema.safeParse({ ...bite, telegraphSeconds: 0.79 }).success).toBe(false);
  });

  it('has 3-5 attacks per boss and the 05 §13 phase thresholds with a 2 s stagger', () => {
    for (const boss of CATALOGUE.bosses) {
      expect(boss.attacks.length).toBeGreaterThanOrEqual(3);
      expect(boss.attacks.length).toBeLessThanOrEqual(5);
      const thresholds = boss.phases.map((p) => p.healthFraction);
      if (boss.phases.length === 2) expect(thresholds).toEqual([1, 0.5]);
      if (boss.phases.length === 3) expect(thresholds).toEqual([1, 0.66, 0.33]);
      expect(boss.phases.slice(1).every((p) => p.staggerSeconds === 2)).toBe(true);
      expect(boss.arena).toEqual({ radiusTiles: 14, resetSeconds: 15 });
      expect(boss.lore.length).toBeGreaterThan(20);
    }
    expect(BOSS_BY_ID.thornback_matriarch.phases).toHaveLength(2);
    expect(BOSS_BY_ID.rime_colossus.phases).toHaveLength(3);
    expect(BOSS_BY_ID.ashen_warden.phases).toHaveLength(3);
  });

  it('uses every shape and the 05 numbers for pulls, statuses and lingering zones', () => {
    const shapes = new Set(CATALOGUE.bosses.flatMap((b) => b.attacks.map((a) => a.shape)));
    expect([...shapes].sort()).toEqual(['cone', 'line', 'pull', 'ring', 'zone']);
    const atk = (bossId: keyof typeof BOSS_BY_ID, id: string) => BOSS_BY_ID[bossId].attacks.find((a) => a.id === id);
    expect(atk('mire_hulk', 'hulk_wade')).toMatchObject({ shape: 'pull', pullTiles: 3, damage: 0 });
    expect(atk('drowned_marauder', 'marauder_harpoon')).toMatchObject({ shape: 'pull', pullTiles: 4, damage: 16 });
    expect(atk('verdant_stalker', 'stalker_spore_burst')?.status).toEqual({ id: 'slow', durationSeconds: 4, magnitude: 0.4 });
    expect(atk('rime_colossus', 'rime_ring_slam')?.status).toEqual({ id: 'slow', durationSeconds: 3, magnitude: 0.5 });
    expect(atk('thornback_matriarch', 'matriarch_charge')?.leavesZone).toMatchObject({ kind: 'thorn_row', durationSeconds: 8, touchDamage: 6 });
    expect(atk('mire_hulk', 'hulk_slam')?.leavesZone).toMatchObject({ kind: 'poison_pool', durationSeconds: 12, radiusTiles: 2, status: { id: 'poison', magnitude: 3 } });
    expect(atk('ember_wyrm', 'wyrm_fire_trail')?.leavesZone).toMatchObject({ kind: 'fire_trail', durationSeconds: 8, status: { id: 'burn', magnitude: 4 } });
    expect(atk('rime_colossus', 'rime_shard_wall')?.leavesZone).toMatchObject({ kind: 'shard_wall', durationSeconds: 10, blocksMovement: true });
    expect(atk('ashen_warden', 'warden_ash_storm')).toMatchObject({ shape: 'zone', safeZones: true, zoneCount: 3, radiusTiles: 2, damagePerSecond: 6, activeSeconds: 5, telegraphSeconds: 2 });
    expect(atk('ashen_warden', 'warden_echo_call')?.summonsEcho).toBe(true);
    expect(BOSS_BY_ID.ember_wyrm.phases[1]?.ventZones).toBe(2);
  });

  it('summons ordinary catalogue enemies, including the charred boar with bramble boar stats', () => {
    const { id: _a, name: _b, description: _c, mvp: _d, drops: _e, ...charred } = ENEMY_BY_ID.charred_boar;
    const { id: _f, name: _g, description: _h, mvp: _i, drops: _j, ...bramble } = ENEMY_BY_ID.bramble_boar;
    expect(charred).toEqual(bramble);
    expect(BOSS_BY_ID.ember_wyrm.phases[2]?.summons).toEqual([{ enemyId: 'charred_boar', count: 2 }]);
    expect(BOSS_BY_ID.ashen_warden.phases[1]?.summons).toEqual([{ enemyId: 'charred_boar', count: 2 }]);
    expect(CATALOGUE.islands.some((i) => i.enemyIds.includes('charred_boar'))).toBe(false);
  });

  it('gives each island template its biome guardian and each guardian a bound, unpackable relic', () => {
    const expected = { hearth_isle: 'thornback_matriarch', greenveil_isle: 'verdant_stalker', murkmire_isle: 'mire_hulk', frostglass_isle: 'rime_colossus', cinder_isle: 'ember_wyrm' } as const;
    for (const t of ISLAND_TEMPLATE_IDS) expect(guardianForTemplate(t)).toBe(expected[t]);
    for (const id of RELIC_ITEM_IDS) {
      const item = ITEM_BY_ID[id];
      expect(item.bound).toBe(true);
      expect(item.tags).toContain(id === 'warden_heart' ? 'completion' : 'relic');
      expect(isPackable(item)).toBe(false);
    }
    expect(relicOfBoss('mire_hulk')).toBe('relic_mire');
    expect(relicOfBoss('gloam_mother')).toBeNull();
    expect(bossOfRelic('relic_ember')).toBe('ember_wyrm');
    expect(bossOfRelic('warden_heart')).toBeNull();
  });

  it('drops the 05 §14 loot: tusk always, fang 50%, roaming rares, and the Warden pool', () => {
    const drop = (bossId: keyof typeof BOSS_BY_ID, itemId: string) => BOSS_BY_ID[bossId].drops.find((d) => d.itemId === itemId);
    expect(drop('thornback_matriarch', 'matriarch_tusk')?.chance).toBe(1);
    expect(drop('verdant_stalker', 'stalker_fang')?.chance).toBe(0.5);
    expect(drop('gloam_mother', 'gloam_silk')).toMatchObject({ min: 3, max: 5, chance: 1 });
    expect(drop('gloam_mother', 'night_lens')?.chance).toBe(0.25);
    expect(drop('drowned_marauder', 'tide_cleaver')?.chance).toBe(0.2);
    expect(drop('hollow_colossus', 'colossus_core')?.chance).toBe(0.3);
    expect(drop('ashen_warden', 'warden_heart')?.chance).toBe(1);
    expect(BOSS_BY_ID.ashen_warden.uniqueWeaponPool).toEqual(['tide_cleaver', 'matriarch_tusk', 'stalker_fang', 'ash_brand']);
    expect(ITEM_BY_ID.ash_brand).toMatchObject({ weaponDamage: 38, durability: 160 });
    expect(ITEM_BY_ID.tide_cleaver).toMatchObject({ weaponDamage: 34, durability: 140 });
    for (const id of ['gloam_silk', 'salt_iron', 'colossus_core', 'wyrm_scale', 'rime_shard', 'night_lens', 'tide_cleaver', 'ash_brand'] as const) expect(isPackable(ITEM_BY_ID[id])).toBe(true);
  });

  it('describes the roaming windows and the world rules from 02 §20 and the M14 decisions', () => {
    expect(BOSS_BY_ID.gloam_mother.roaming).toEqual({ window: 'night', habitat: 'any', departs: 'dawn' });
    expect(BOSS_BY_ID.drowned_marauder.roaming).toEqual({ window: 'any', habitat: 'shoreline', departs: 'dawn_after_night' });
    expect(BOSS_BY_ID.hollow_colossus.roaming).toEqual({ window: 'day', habitat: 'ruins', departs: 'dusk' });
    expect(BOSS_RULES).toMatchObject({ healthScaleMultiplier: 1.6, healthScaleMinPlayers: 4, guardianRespawnDays: 2, roamingKeepOutTiles: 20, echoHealthFraction: 0.4, maxEchoesAlive: 1 });
    expect(BOSS_RULES.roamingFirstDueDays).toEqual({ min: 2, max: 3 });
    expect(BOSS_RULES.roamingIntervalDays).toEqual({ min: 1.5, max: 3 });
  });

  it('reports a phase that lists an attack the boss does not define', () => {
    const broken = structuredClone(CATALOGUE);
    const boss = broken.bosses.find((b) => b.id === 'mire_hulk');
    if (!boss?.phases[0]) throw new Error('fixture missing');
    boss.phases[0].attackIds = ['hulk_slam', 'warden_ash_lash'];
    const problems = validateCatalogue(broken);
    expect(problems).toContain('bosses: mire_hulk phase 0 lists attack warden_ash_lash it does not define');
    if (boss.phases[1]) boss.phases[1].attackIds = ['hulk_slam', 'hulk_hurl'];
    expect(validateCatalogue(broken)).toContain('bosses: mire_hulk attack hulk_wade is in no phase');
  });
});
