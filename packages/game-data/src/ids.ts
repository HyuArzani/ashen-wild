import { z } from 'zod';

/**
 * Stable content IDs. These are persisted in saves and sent over the wire,
 * so never rename or reuse one; deprecate instead.
 */

export const ITEM_IDS = [
  // resources and ingredients (05_GAME_DATA §2)
  'branch',
  'wood_log',
  'flint',
  'stone',
  'plant_fiber',
  'berry',
  'mushroom',
  'herb',
  'raw_meat',
  'cooked_meat',
  'rope',
  'iron_ore',
  'iron_ingot',
  'ancient_shard',
  // M13 biome resources (05 §9)
  'reed',
  'bog_iron',
  'frost_lichen',
  'ice_crystal',
  'ember_ore',
  'obsidian',
  // tools and equipment (§3)
  'primitive_axe',
  'stone_pickaxe',
  'field_knife',
  'wooden_club',
  'reinforced_axe',
  'reinforced_pickaxe',
  'reinforced_club',
  'padded_vest',
  // recipe outputs not listed as items in §2/§3 (ASSUMPTION: kits are items that place structures)
  'campfire_kit',
  'workbench_kit',
  'storage_box_kit',
  'raft_kit',
  'boat_repair_kit',
  'herbal_tonic',
  'warming_stew',
  // M14 boss loot and relics (05 §14). Relics and warden_heart are bound (never packable).
  'relic_thorn',
  'relic_verdant',
  'relic_mire',
  'relic_rime',
  'relic_ember',
  'warden_heart',
  'gloam_silk',
  'night_lens',
  'salt_iron',
  'tide_cleaver',
  'colossus_core',
  'matriarch_tusk',
  'stalker_fang',
  'wyrm_scale',
  'rime_shard',
  'ash_brand',
] as const;
export const ItemIdSchema = z.enum(ITEM_IDS);
export type ItemId = z.infer<typeof ItemIdSchema>;

export const RECIPE_IDS = [
  'rope_basic',
  'axe_primitive',
  'pickaxe_stone',
  'knife_field',
  'club_wood',
  'campfire',
  'workbench',
  'storage_box',
  'raft',
  'padded_vest',
  'reinforced_axe',
  'cooked_meat',
  'herbal_tonic',
  'reinforced_club',
  'boat_repair_kit',
  // M13
  'pickaxe_reinforced',
  'iron_ingot',
  'iron_ingot_bog',
  'rope_reed',
  'warming_stew',
] as const;
export const RecipeIdSchema = z.enum(RECIPE_IDS);
export type RecipeId = z.infer<typeof RecipeIdSchema>;

export const RESOURCE_NODE_IDS = [
  'young_tree',
  'fallen_branch',
  'flint_rock',
  'stone_rock',
  'fiber_patch',
  'berry_bush',
  'herb_patch',
  'iron_vein',
  // M13
  'mushroom_cluster',
  'reed_bed',
  'bog_iron_deposit',
  'frost_lichen_patch',
  'ice_crystal_node',
  'ember_ore_vein',
  'obsidian_outcrop',
] as const;
export const ResourceNodeIdSchema = z.enum(RESOURCE_NODE_IDS);
export type ResourceNodeId = z.infer<typeof ResourceNodeIdSchema>;

export const CHARACTER_IDS = ['rowan', 'mira'] as const;
export const CharacterIdSchema = z.enum(CHARACTER_IDS);
export type CharacterId = z.infer<typeof CharacterIdSchema>;

/** M14: `charred_boar` is the boss summon of ember_wyrm P3 and ashen_warden P2 (bramble_boar stats); it is in no island's enemy list. */
export const ENEMY_IDS = ['bramble_boar', 'gloam_mite', 'hollow_sentinel', 'charred_boar'] as const;
export const EnemyIdSchema = z.enum(ENEMY_IDS);
export type EnemyId = z.infer<typeof EnemyIdSchema>;

/** M14 boss roster, pool A (05 §13). Glass Sovereign and pool B are M19. */
export const BOSS_IDS = [
  'thornback_matriarch',
  'verdant_stalker',
  'mire_hulk',
  'rime_colossus',
  'ember_wyrm',
  'gloam_mother',
  'drowned_marauder',
  'hollow_colossus',
  'ashen_warden',
] as const;
export const BossIdSchema = z.enum(BOSS_IDS);
export type BossId = z.infer<typeof BossIdSchema>;

export const BOSS_KINDS = ['guardian', 'roaming', 'final'] as const;
export const BossKindSchema = z.enum(BOSS_KINDS);
export type BossKind = z.infer<typeof BossKindSchema>;

/** M14: every boss attack, unique across the roster so the client can key art and sound by id alone. */
export const BOSS_ATTACK_IDS = [
  // thornback_matriarch
  'matriarch_charge',
  'matriarch_gore',
  'matriarch_stomp',
  // verdant_stalker
  'stalker_lunge',
  'stalker_vanish',
  'stalker_rake',
  'stalker_spore_burst',
  // mire_hulk
  'hulk_slam',
  'hulk_hurl',
  'hulk_wade',
  // rime_colossus
  'rime_ring_slam',
  'rime_shard_wall',
  'rime_frost_breath',
  'rime_avalanche',
  // ember_wyrm
  'wyrm_fire_trail',
  'wyrm_dive',
  'wyrm_tail_sweep',
  'wyrm_ember_rain',
  // gloam_mother
  'gloam_burrow',
  'gloam_swarm_call',
  'gloam_bite',
  // drowned_marauder
  'marauder_harpoon',
  'marauder_tidal_sweep',
  'marauder_anchor_toss',
  // hollow_colossus
  'colossus_slam_chain',
  'colossus_sweep',
  'colossus_hurl_rubble',
  // ashen_warden
  'warden_ash_lash',
  'warden_ember_rain',
  'warden_cinder_ring',
  'warden_ash_storm',
  'warden_echo_call',
] as const;
export const BossAttackIdSchema = z.enum(BOSS_ATTACK_IDS);
export type BossAttackId = z.infer<typeof BossAttackIdSchema>;

/** M14 telegraph shapes (02 §20, 04 §16). */
export const TELEGRAPH_SHAPES = ['line', 'cone', 'ring', 'zone', 'pull'] as const;
export const TelegraphShapeSchema = z.enum(TELEGRAPH_SHAPES);
export type TelegraphShape = z.infer<typeof TelegraphShapeSchema>;

/** M14 lingering boss zones: left behind by an attack or opened by a phase change; removed on boss death or arena reset. */
export const BOSS_ZONE_KINDS = ['thorn_row', 'poison_pool', 'fire_trail', 'shard_wall', 'ember_vent'] as const;
export const BossZoneKindSchema = z.enum(BOSS_ZONE_KINDS);
export type BossZoneKind = z.infer<typeof BossZoneKindSchema>;

/** M14 timed combat statuses a boss attack or zone applies to a player. Not saved (like the M13 statuses). */
export const AFFLICTION_IDS = ['slow', 'poison', 'burn'] as const;
export const AfflictionIdSchema = z.enum(AFFLICTION_IDS);
export type AfflictionId = z.infer<typeof AfflictionIdSchema>;

export const STRUCTURE_IDS = ['campfire', 'workbench', 'storage_box', 'raft_dock'] as const;
export const StructureIdSchema = z.enum(STRUCTURE_IDS);
export type StructureId = z.infer<typeof StructureIdSchema>;

export const ISLAND_TEMPLATE_IDS = [
  'hearth_isle',
  'greenveil_isle',
  'murkmire_isle',
  'frostglass_isle',
  'cinder_isle',
] as const;
export const IslandTemplateIdSchema = z.enum(ISLAND_TEMPLATE_IDS);
export type IslandTemplateId = z.infer<typeof IslandTemplateIdSchema>;

export const POI_IDS = [
  'abandoned_camp',
  'overgrown_shrine',
  'broken_watchtower',
  'shipwreck',
  'ancient_root',
  'waystone',
  // M13: empty arenas until M14
  'boss_lair',
  'final_gate',
] as const;
export const PoiIdSchema = z.enum(POI_IDS);
export type PoiId = z.infer<typeof PoiIdSchema>;

/** M13: ground art and sub-palette selector. The six terrain tile classes and their collision never change. */
export const ISLAND_BIOMES = ['temperate', 'woodland', 'swamp', 'frost', 'volcanic'] as const;
export const IslandBiomeSchema = z.enum(ISLAND_BIOMES);
export type IslandBiome = z.infer<typeof IslandBiomeSchema>;

/** M13 hazards (05 §9). Each has a cheap counter: tonic, stew, timing. */
export const HAZARD_IDS = ['poison_pool', 'cold', 'heat_vent'] as const;
export const HazardIdSchema = z.enum(HAZARD_IDS);
export type HazardId = z.infer<typeof HazardIdSchema>;

export const SKILL_NODE_IDS = [
  'rowan_efficient_chopper',
  'rowan_careful_hands',
  'rowan_trail_sense',
  'mira_prepared_remedies',
  'mira_gentle_recovery',
  'mira_foragers_eye',
] as const;
export const SkillNodeIdSchema = z.enum(SKILL_NODE_IDS);
export type SkillNodeId = z.infer<typeof SkillNodeIdSchema>;

/** Progression milestones that unlock recipes or grant skill points. */
export const MILESTONE_IDS = [
  'first_gather',
  'first_craft',
  'campfire_built',
  'workbench_built',
  'first_night_survived',
  'raft_built',
  'second_island_reached',
  'first_enemy_defeated',
] as const;
export const MilestoneIdSchema = z.enum(MILESTONE_IDS);
export type MilestoneId = z.infer<typeof MilestoneIdSchema>;

export const STATION_IDS = ['hand', 'campfire', 'workbench'] as const;
export const StationIdSchema = z.enum(STATION_IDS);
export type StationId = z.infer<typeof StationIdSchema>;

export const TOOL_KINDS = ['axe', 'pickaxe', 'knife'] as const;
export const ToolKindSchema = z.enum(TOOL_KINDS);
export type ToolKind = z.infer<typeof ToolKindSchema>;
