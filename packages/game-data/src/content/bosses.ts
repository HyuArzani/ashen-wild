import type { BossAttack, BossDefinition, BossPhase } from '../schemas';
import type { PoiId } from '../ids';

/**
 * M14 boss roster, pool A (05 §13, lore stubs from 07 §2). Every number 05 does not give is marked ASSUMPTION and listed in
 * docs/assumptions.md M14. Distances in tiles, times in seconds; T/A/R = telegraph / active / recovery.
 */

/** World-level boss rules (02 §20, 05 §13, orchestrator decisions D5, D8, D10, D11, D12). */
export const BOSS_RULES = {
  /** Boss max health x1.6 when at least 4 players are in the arena at engage time; fixed for the fight. */
  healthScaleMultiplier: 1.6,
  healthScaleMinPlayers: 4,
  /** Guardians respawn this many in-game days after a defeat. */
  guardianRespawnDays: 2,
  /** Roaming schedule per island: first due 2-3 in-game days after creation, then every 1.5-3 days after the boss leaves. */
  roamingFirstDueDays: { min: 2, max: 3 },
  roamingIntervalDays: { min: 1.5, max: 3 },
  /** Roaming bosses spawn and stay at least this far from every waystone and campfire. */
  roamingKeepOutTiles: 20,
  /** Warden P3 echoes: share of the guardian's health, at most one alive. */
  echoHealthFraction: 0.4,
  maxEchoesAlive: 1,
  /** POIs that make an island eligible for hollow_colossus (habitat `ruins`). */
  ruinPoiIds: ['overgrown_shrine', 'broken_watchtower', 'ancient_root'] as readonly PoiId[],
  /** ASSUMPTION: distance from the final gate's interact tile within which a relic can be delivered (the gate is 7 tiles wide). */
  gateDeliveryRangeUnits: 96,
} as const;

const NO_ZONE = null;

/** Builder with the common defaults; every field of the schema stays explicit in the output. */
function attack(a: Pick<BossAttack, 'id' | 'name' | 'shape' | 'aim' | 'rangeTiles' | 'telegraphSeconds' | 'activeSeconds' | 'recoverySeconds' | 'cooldownSeconds' | 'damage'> & Partial<BossAttack>): BossAttack {
  return {
    movement: 'none',
    zoneCount: 1,
    safeZones: false,
    hits: 1,
    damagePerSecond: 0,
    status: null,
    hiddenSeconds: 0,
    leavesZone: NO_ZONE,
    summons: [],
    summonsEcho: false,
    ...a,
  };
}

const phase = (healthFraction: number, attackIds: BossPhase['attackIds'], extra: Partial<BossPhase> = {}): BossPhase => ({
  healthFraction,
  attackIds,
  summons: [],
  ventZones: 0,
  // 05 §13: every phase switch staggers the boss for 2 s
  staggerSeconds: healthFraction === 1 ? 0 : 2,
  ...extra,
});

const ARENA = { radiusTiles: 14, resetSeconds: 15 } as const;

export const BOSSES: readonly BossDefinition[] = [
  {
    id: 'thornback_matriarch',
    name: 'Thornback Matriarch',
    title: 'Guardian of Hearth Isle',
    description: 'The oldest boar of the isle. Charges that leave thorn rows; calls the herd.',
    lore: 'The oldest boar of the isle, her back a hedge of living thorn; the thorns she sheds stay in the ground behind her.',
    kind: 'guardian',
    biomes: ['temperate'],
    health: 520,
    moveSpeed: 90, // ASSUMPTION within 05's 80-100
    attacks: [
      // ASSUMPTION: charge length 8, width 1.5; leaves a thorn row (6 on touch, re-hit every 1 s)
      attack({ id: 'matriarch_charge', name: 'Charge', shape: 'line', aim: 'facing', movement: 'charge', rangeTiles: 8, lengthTiles: 8, widthTiles: 1.5, telegraphSeconds: 1.0, activeSeconds: 0.6, recoverySeconds: 1.8, cooldownSeconds: 6, damage: 24, leavesZone: { kind: 'thorn_row', durationSeconds: 8, damagePerSecond: 0, touchDamage: 6, touchIntervalSeconds: 1, status: null, blocksMovement: false } }),
      attack({ id: 'matriarch_gore', name: 'Gore', shape: 'cone', aim: 'facing', rangeTiles: 2.5, radiusTiles: 2.5, angleDegrees: 90, telegraphSeconds: 0.8, activeSeconds: 0.3, recoverySeconds: 1.2, cooldownSeconds: 3, damage: 18 }),
      attack({ id: 'matriarch_stomp', name: 'Stomp', shape: 'ring', aim: 'self', rangeTiles: 3, radiusTiles: 3, telegraphSeconds: 1.2, activeSeconds: 0.2, recoverySeconds: 2.0, cooldownSeconds: 7, damage: 14 }),
    ],
    phases: [
      phase(1, ['matriarch_charge', 'matriarch_gore', 'matriarch_stomp']),
      phase(0.5, ['matriarch_charge', 'matriarch_gore', 'matriarch_stomp'], { summons: [{ enemyId: 'bramble_boar', count: 2 }] }),
    ],
    arena: ARENA,
    drops: [
      { itemId: 'matriarch_tusk', min: 1, max: 1, chance: 1 },
      { itemId: 'raw_meat', min: 2, max: 4, chance: 1 }, // ASSUMPTION
    ],
    relicItemId: 'relic_thorn',
    uniqueWeaponPool: [],
    roaming: null,
  },
  {
    id: 'verdant_stalker',
    name: 'Verdant Stalker',
    title: 'Guardian of Greenveil Isle',
    description: 'A many-jointed hunter the colour of wet leaves. Vanishes into foliage and lunges from behind.',
    lore: 'A tall, many-jointed hunter the colour of wet leaves that comes back behind whoever is furthest from the group.',
    kind: 'guardian',
    biomes: ['woodland'],
    health: 460,
    moveSpeed: 100, // ASSUMPTION
    attacks: [
      attack({ id: 'stalker_lunge', name: 'Lunge', shape: 'line', aim: 'facing', movement: 'leap', rangeTiles: 6, lengthTiles: 6, widthTiles: 1.2, telegraphSeconds: 0.8, activeSeconds: 0.3, recoverySeconds: 1.0, cooldownSeconds: 4, damage: 22 }),
      // 05: "no dmg, fades 2 s, reappears behind the farthest player". ASSUMPTION: T 0.8 (D4), A 0.2, R 0.6, marker r=1.5, cooldown 12, range 14
      attack({ id: 'stalker_vanish', name: 'Vanish', shape: 'zone', aim: 'farthest', movement: 'vanish', rangeTiles: 14, radiusTiles: 1.5, hiddenSeconds: 2, telegraphSeconds: 0.8, activeSeconds: 0.2, recoverySeconds: 0.6, cooldownSeconds: 12, damage: 0 }),
      attack({ id: 'stalker_rake', name: 'Rake', shape: 'cone', aim: 'facing', rangeTiles: 2.5, radiusTiles: 2.5, angleDegrees: 100, hits: 2, telegraphSeconds: 0.9, activeSeconds: 0.4, recoverySeconds: 1.4, cooldownSeconds: 3, damage: 16 }),
      attack({ id: 'stalker_spore_burst', name: 'Spore Burst', shape: 'zone', aim: 'self', rangeTiles: 4, radiusTiles: 4, telegraphSeconds: 1.2, activeSeconds: 0.2, recoverySeconds: 2.0, cooldownSeconds: 8, damage: 10, status: { id: 'slow', durationSeconds: 4, magnitude: 0.4 } }),
    ],
    phases: [
      phase(1, ['stalker_lunge', 'stalker_vanish', 'stalker_rake']),
      phase(0.5, ['stalker_lunge', 'stalker_vanish', 'stalker_rake', 'stalker_spore_burst'], { summons: [{ enemyId: 'gloam_mite', count: 3 }] }),
    ],
    arena: ARENA,
    drops: [
      { itemId: 'stalker_fang', min: 1, max: 1, chance: 0.5 },
      { itemId: 'herb', min: 2, max: 3, chance: 1 }, // ASSUMPTION
    ],
    relicItemId: 'relic_verdant',
    uniqueWeaponPool: [],
    roaming: null,
  },
  {
    id: 'mire_hulk',
    name: 'Mire Hulk',
    title: 'Guardian of Murkmire Isle',
    description: 'A mound of bog and bone. Slow slams that leave poison pools; drags the unwary in.',
    lore: 'A mound of bog and bone that wakes when the swamp is disturbed; every slam leaves a pool that keeps hurting.',
    kind: 'guardian',
    biomes: ['swamp'],
    health: 700,
    moveSpeed: 80, // ASSUMPTION
    attacks: [
      // pool r=2 for 12 s, 3/s while inside (ASSUMPTION: as a poison status lasting 1 s after leaving)
      attack({ id: 'hulk_slam', name: 'Slam', shape: 'ring', aim: 'self', rangeTiles: 2.5, radiusTiles: 2.5, telegraphSeconds: 1.4, activeSeconds: 0.2, recoverySeconds: 2.4, cooldownSeconds: 5, damage: 26, leavesZone: { kind: 'poison_pool', durationSeconds: 12, radiusTiles: 2, damagePerSecond: 0, touchDamage: 0, touchIntervalSeconds: 1, status: { id: 'poison', durationSeconds: 1, magnitude: 3 }, blocksMovement: false } }),
      attack({ id: 'hulk_hurl', name: 'Hurl', shape: 'zone', aim: 'target', rangeTiles: 10, radiusTiles: 2, telegraphSeconds: 1.1, activeSeconds: 0.3, recoverySeconds: 1.6, cooldownSeconds: 5, damage: 18 }),
      // ASSUMPTION: pull area 6 long x 4 wide toward the target
      attack({ id: 'hulk_wade', name: 'Wade', shape: 'pull', aim: 'facing', rangeTiles: 6, lengthTiles: 6, widthTiles: 4, pullTiles: 3, telegraphSeconds: 1.0, activeSeconds: 0.5, recoverySeconds: 1.5, cooldownSeconds: 9, damage: 0 }),
    ],
    phases: [
      phase(1, ['hulk_slam', 'hulk_hurl', 'hulk_wade']),
      phase(0.5, ['hulk_slam', 'hulk_hurl', 'hulk_wade'], { summons: [{ enemyId: 'gloam_mite', count: 2 }, { enemyId: 'bramble_boar', count: 1 }] }),
    ],
    arena: ARENA,
    drops: [
      { itemId: 'bog_iron', min: 2, max: 4, chance: 1 }, // ASSUMPTION
      { itemId: 'reed', min: 3, max: 5, chance: 1 }, // ASSUMPTION
    ],
    relicItemId: 'relic_mire',
    uniqueWeaponPool: [],
    roaming: null,
  },
  {
    id: 'rime_colossus',
    name: 'Rime Colossus',
    title: 'Guardian of Frostglass Isle',
    description: 'Glass and old ice in the shape of a sentinel. Ring slams, slowing frost and shard walls.',
    lore: 'Glass and old ice in the shape of a sentinel, four times the size; its shard walls close off escape routes.',
    kind: 'guardian',
    biomes: ['frost'],
    health: 800,
    moveSpeed: 80, // ASSUMPTION
    attacks: [
      attack({ id: 'rime_ring_slam', name: 'Ring Slam', shape: 'ring', aim: 'self', rangeTiles: 3, radiusTiles: 3, telegraphSeconds: 1.4, activeSeconds: 0.2, recoverySeconds: 2.6, cooldownSeconds: 6, damage: 28, status: { id: 'slow', durationSeconds: 3, magnitude: 0.5 } }),
      // a line of 5 shards (ASSUMPTION: 5 long, 1 wide, across the target's path) that blocks movement for 10 s
      attack({ id: 'rime_shard_wall', name: 'Shard Wall', shape: 'line', aim: 'target', rangeTiles: 10, lengthTiles: 5, widthTiles: 1, telegraphSeconds: 1.2, activeSeconds: 0.3, recoverySeconds: 1.5, cooldownSeconds: 12, damage: 0, leavesZone: { kind: 'shard_wall', durationSeconds: 10, damagePerSecond: 0, touchDamage: 0, touchIntervalSeconds: 1, status: null, blocksMovement: true } }),
      // ASSUMPTION: breath cone 4 tiles, 60 degrees
      attack({ id: 'rime_frost_breath', name: 'Frost Breath', shape: 'cone', aim: 'facing', rangeTiles: 4, radiusTiles: 4, angleDegrees: 60, telegraphSeconds: 1.0, activeSeconds: 0.8, recoverySeconds: 2.0, cooldownSeconds: 5, damage: 20 }),
      attack({ id: 'rime_avalanche', name: 'Avalanche', shape: 'zone', aim: 'players', rangeTiles: 14, radiusTiles: 2, zoneCount: 3, telegraphSeconds: 1.5, activeSeconds: 0.2, recoverySeconds: 2.5, cooldownSeconds: 10, damage: 22 }),
    ],
    phases: [
      phase(1, ['rime_ring_slam', 'rime_shard_wall', 'rime_frost_breath']),
      phase(0.66, ['rime_ring_slam', 'rime_shard_wall', 'rime_frost_breath', 'rime_avalanche']),
      phase(0.33, ['rime_ring_slam', 'rime_shard_wall', 'rime_frost_breath', 'rime_avalanche'], { summons: [{ enemyId: 'hollow_sentinel', count: 1 }] }),
    ],
    arena: ARENA,
    drops: [
      { itemId: 'rime_shard', min: 1, max: 2, chance: 1 }, // ASSUMPTION: always, 1-2
      { itemId: 'ice_crystal', min: 1, max: 2, chance: 0.5 }, // ASSUMPTION
    ],
    relicItemId: 'relic_rime',
    uniqueWeaponPool: [],
    roaming: null,
  },
  {
    id: 'ember_wyrm',
    name: 'Ember Wyrm',
    title: 'Guardian of Cinder Isle',
    description: 'A long serpent of cooled lava. Fire trails, dive-bombs and, at the end, the vents join in.',
    lore: 'A long, low serpent of cooled lava with a furnace for a chest; it circles, dives and leaves burning trails.',
    kind: 'guardian',
    biomes: ['volcanic'],
    health: 760,
    moveSpeed: 100, // ASSUMPTION
    attacks: [
      // trail 8 s, 4/s (ASSUMPTION: as a burn status lasting 1 s after leaving); line 8 x 1.2
      attack({ id: 'wyrm_fire_trail', name: 'Fire Trail', shape: 'line', aim: 'facing', movement: 'charge', rangeTiles: 8, lengthTiles: 8, widthTiles: 1.2, telegraphSeconds: 0.9, activeSeconds: 0.6, recoverySeconds: 1.4, cooldownSeconds: 6, damage: 20, leavesZone: { kind: 'fire_trail', durationSeconds: 8, damagePerSecond: 0, touchDamage: 0, touchIntervalSeconds: 1, status: { id: 'burn', durationSeconds: 1, magnitude: 4 }, blocksMovement: false } }),
      attack({ id: 'wyrm_dive', name: 'Dive', shape: 'zone', aim: 'target', movement: 'leap', rangeTiles: 12, radiusTiles: 2.5, telegraphSeconds: 1.6, activeSeconds: 0.2, recoverySeconds: 2.2, cooldownSeconds: 8, damage: 30 }),
      // ASSUMPTION: reach 3
      attack({ id: 'wyrm_tail_sweep', name: 'Tail Sweep', shape: 'cone', aim: 'facing', rangeTiles: 3, radiusTiles: 3, angleDegrees: 180, telegraphSeconds: 0.8, activeSeconds: 0.3, recoverySeconds: 1.2, cooldownSeconds: 4, damage: 18 }),
      attack({ id: 'wyrm_ember_rain', name: 'Ember Rain', shape: 'zone', aim: 'arena', rangeTiles: 14, radiusTiles: 1.5, zoneCount: 6, telegraphSeconds: 1.5, activeSeconds: 0.2, recoverySeconds: 3.0, cooldownSeconds: 10, damage: 14 }),
    ],
    phases: [
      phase(1, ['wyrm_fire_trail', 'wyrm_dive', 'wyrm_tail_sweep']),
      phase(0.66, ['wyrm_fire_trail', 'wyrm_dive', 'wyrm_tail_sweep'], { ventZones: 2 }),
      phase(0.33, ['wyrm_fire_trail', 'wyrm_dive', 'wyrm_tail_sweep', 'wyrm_ember_rain'], { summons: [{ enemyId: 'charred_boar', count: 2 }] }),
    ],
    arena: ARENA,
    drops: [
      { itemId: 'wyrm_scale', min: 1, max: 2, chance: 1 }, // ASSUMPTION: always, 1-2
      { itemId: 'ember_ore', min: 2, max: 3, chance: 1 }, // ASSUMPTION
    ],
    relicItemId: 'relic_ember',
    uniqueWeaponPool: [],
    roaming: null,
  },
  {
    id: 'gloam_mother',
    name: 'Gloam Mother',
    title: 'Roaming, night only',
    description: 'The queen of the mites. Burrows and surfaces beneath the unwary; calls her brood in waves.',
    lore: 'The queen of the mites, never seen by day; she surfaces beneath the unwary and calls her brood in waves.',
    kind: 'roaming',
    biomes: [],
    health: 380,
    moveSpeed: 110, // ASSUMPTION
    attacks: [
      // "vanishes 3 s": ASSUMPTION hidden 2 s, then the 1.0 s telegraph under the player
      attack({ id: 'gloam_burrow', name: 'Burrow', shape: 'zone', aim: 'target', movement: 'burrow', rangeTiles: 10, radiusTiles: 1.5, hiddenSeconds: 2, telegraphSeconds: 1.0, activeSeconds: 0.2, recoverySeconds: 1.5, cooldownSeconds: 9, damage: 20 }),
      // ASSUMPTION: marker r=2 at the boss, cooldown 15
      attack({ id: 'gloam_swarm_call', name: 'Swarm Call', shape: 'zone', aim: 'self', rangeTiles: 14, radiusTiles: 2, telegraphSeconds: 1.5, activeSeconds: 0, recoverySeconds: 2.0, cooldownSeconds: 15, damage: 0, summons: [{ enemyId: 'gloam_mite', count: 4 }] }),
      // 05 gives T 0.6: clamped to 0.8 (D4). ASSUMPTION: cone 2 tiles, 70 degrees
      attack({ id: 'gloam_bite', name: 'Bite', shape: 'cone', aim: 'facing', rangeTiles: 2, radiusTiles: 2, angleDegrees: 70, telegraphSeconds: 0.8, activeSeconds: 0.2, recoverySeconds: 0.9, cooldownSeconds: 2, damage: 14 }),
    ],
    phases: [phase(1, ['gloam_burrow', 'gloam_swarm_call', 'gloam_bite'])],
    arena: ARENA,
    drops: [
      { itemId: 'gloam_silk', min: 3, max: 5, chance: 1 },
      { itemId: 'night_lens', min: 1, max: 1, chance: 0.25 },
    ],
    relicItemId: null,
    uniqueWeaponPool: [],
    roaming: { window: 'night', habitat: 'any', departs: 'dawn' },
  },
  {
    id: 'drowned_marauder',
    name: 'Drowned Marauder',
    title: 'Roaming, shoreline',
    description: 'Something that was once a sailor, dragging an anchor and a harpoon along the tide line.',
    lore: 'Something that was once a sailor, dragging an anchor and a harpoon along the tide line and pulling victims to the water.',
    kind: 'roaming',
    biomes: [],
    health: 440,
    moveSpeed: 90, // ASSUMPTION
    attacks: [
      // ASSUMPTION: harpoon line 8 x 1
      attack({ id: 'marauder_harpoon', name: 'Harpoon', shape: 'pull', aim: 'facing', rangeTiles: 8, lengthTiles: 8, widthTiles: 1, pullTiles: 4, telegraphSeconds: 1.1, activeSeconds: 0.3, recoverySeconds: 1.8, cooldownSeconds: 7, damage: 16 }),
      // ASSUMPTION: line 10 x 2 along the shore
      attack({ id: 'marauder_tidal_sweep', name: 'Tidal Sweep', shape: 'line', aim: 'shoreline', rangeTiles: 6, lengthTiles: 10, widthTiles: 2, telegraphSeconds: 1.3, activeSeconds: 0.5, recoverySeconds: 2.0, cooldownSeconds: 9, damage: 24 }),
      attack({ id: 'marauder_anchor_toss', name: 'Anchor Toss', shape: 'zone', aim: 'target', rangeTiles: 9, radiusTiles: 2, telegraphSeconds: 1.2, activeSeconds: 0.2, recoverySeconds: 1.6, cooldownSeconds: 5, damage: 22 }),
    ],
    phases: [phase(1, ['marauder_harpoon', 'marauder_tidal_sweep', 'marauder_anchor_toss'])],
    arena: ARENA,
    drops: [
      { itemId: 'salt_iron', min: 2, max: 4, chance: 1 },
      { itemId: 'tide_cleaver', min: 1, max: 1, chance: 0.2 },
    ],
    relicItemId: null,
    uniqueWeaponPool: [],
    roaming: { window: 'any', habitat: 'shoreline', departs: 'dawn_after_night' },
  },
  {
    id: 'hollow_colossus',
    name: 'Hollow Colossus',
    title: 'Roaming, ruins',
    description: 'A sentinel that kept growing. Walks forward through three slams, then sweeps.',
    lore: 'A sentinel that kept growing; it walks forward through three slams in a row, then sweeps whatever is left standing.',
    kind: 'roaming',
    biomes: [],
    health: 600,
    moveSpeed: 70, // ASSUMPTION
    attacks: [
      // 3 ring slams r=2.5 walking forward (ASSUMPTION: 2.5 tiles apart), A 0.2 x3 (ASSUMPTION: 0.5 s between hits)
      attack({ id: 'colossus_slam_chain', name: 'Slam Chain', shape: 'ring', aim: 'facing', movement: 'walk', rangeTiles: 5, radiusTiles: 2.5, zoneCount: 3, hits: 3, telegraphSeconds: 1.2, activeSeconds: 1.2, recoverySeconds: 2.4, cooldownSeconds: 8, damage: 20 }),
      // ASSUMPTION: reach 3
      attack({ id: 'colossus_sweep', name: 'Sweep', shape: 'cone', aim: 'facing', rangeTiles: 3, radiusTiles: 3, angleDegrees: 180, telegraphSeconds: 1.0, activeSeconds: 0.3, recoverySeconds: 1.4, cooldownSeconds: 4, damage: 22 }),
      // 07: targets the farthest player
      attack({ id: 'colossus_hurl_rubble', name: 'Hurl Rubble', shape: 'zone', aim: 'farthest', rangeTiles: 12, radiusTiles: 2, telegraphSeconds: 1.1, activeSeconds: 0.2, recoverySeconds: 1.6, cooldownSeconds: 6, damage: 18 }),
    ],
    phases: [phase(1, ['colossus_slam_chain', 'colossus_sweep', 'colossus_hurl_rubble'])],
    arena: ARENA,
    drops: [
      { itemId: 'ancient_shard', min: 2, max: 2, chance: 1 },
      { itemId: 'colossus_core', min: 1, max: 1, chance: 0.3 },
    ],
    relicItemId: null,
    uniqueWeaponPool: [],
    roaming: { window: 'day', habitat: 'ruins', departs: 'dusk' },
  },
  {
    id: 'ashen_warden',
    name: 'The Ashen Warden',
    title: 'Keeper of the Final Gate',
    description: 'The Ashen Heart\'s keeper. Ash storm, ember rain, and in its last phase the echoes of beaten guardians.',
    lore: 'The Ashen Heart\'s keeper, awake at last; in its last breath it summons echoes of every guardian the party has beaten.',
    kind: 'final',
    biomes: [],
    health: 1400,
    moveSpeed: 90, // ASSUMPTION
    attacks: [
      // ASSUMPTION: lash 7 x 1.5
      attack({ id: 'warden_ash_lash', name: 'Ash Lash', shape: 'line', aim: 'facing', rangeTiles: 7, lengthTiles: 7, widthTiles: 1.5, telegraphSeconds: 0.9, activeSeconds: 0.4, recoverySeconds: 1.4, cooldownSeconds: 3, damage: 24 }),
      attack({ id: 'warden_ember_rain', name: 'Ember Rain', shape: 'zone', aim: 'players', rangeTiles: 14, radiusTiles: 1.5, zoneCount: 5, telegraphSeconds: 1.5, activeSeconds: 0.2, recoverySeconds: 2.6, cooldownSeconds: 9, damage: 14 }),
      attack({ id: 'warden_cinder_ring', name: 'Cinder Ring', shape: 'ring', aim: 'self', rangeTiles: 3, radiusTiles: 3, telegraphSeconds: 1.3, activeSeconds: 0.2, recoverySeconds: 2.2, cooldownSeconds: 6, damage: 22 }),
      // arena-wide 6/s for 5 s outside 3 safe circles r=2 shown during the 2 s telegraph. ASSUMPTION: R 2.0, cooldown 20
      attack({ id: 'warden_ash_storm', name: 'Ash Storm', shape: 'zone', aim: 'arena', rangeTiles: 14, radiusTiles: 2, zoneCount: 3, safeZones: true, telegraphSeconds: 2.0, activeSeconds: 5, recoverySeconds: 2.0, cooldownSeconds: 20, damage: 0, damagePerSecond: 6 }),
      // ASSUMPTION: T 1.5, A 0, R 2.0, cooldown 20, marker r=2 where the echo appears
      attack({ id: 'warden_echo_call', name: 'Echo Call', shape: 'zone', aim: 'arena', rangeTiles: 14, radiusTiles: 2, telegraphSeconds: 1.5, activeSeconds: 0, recoverySeconds: 2.0, cooldownSeconds: 20, damage: 0, summonsEcho: true }),
    ],
    phases: [
      phase(1, ['warden_ash_lash', 'warden_ember_rain', 'warden_cinder_ring']),
      phase(0.66, ['warden_ash_lash', 'warden_ember_rain', 'warden_cinder_ring', 'warden_ash_storm'], { summons: [{ enemyId: 'charred_boar', count: 2 }] }),
      phase(0.33, ['warden_ash_lash', 'warden_ember_rain', 'warden_cinder_ring', 'warden_ash_storm', 'warden_echo_call']),
    ],
    arena: ARENA,
    drops: [
      { itemId: 'warden_heart', min: 1, max: 1, chance: 1 },
      { itemId: 'ancient_shard', min: 3, max: 3, chance: 1 },
    ],
    relicItemId: null,
    uniqueWeaponPool: ['tide_cleaver', 'matriarch_tusk', 'stalker_fang', 'ash_brand'],
    roaming: null,
  },
];
