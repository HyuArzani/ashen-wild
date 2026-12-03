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
  // tools and equipment (§3)
  'primitive_axe',
  'stone_pickaxe',
  'field_knife',
  'wooden_club',
  'reinforced_axe',
  'reinforced_club',
  'padded_vest',
  // recipe outputs not listed as items in §2/§3 (ASSUMPTION: kits are items that place structures)
  'campfire_kit',
  'workbench_kit',
  'storage_box_kit',
  'raft_kit',
  'boat_repair_kit',
  'herbal_tonic',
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
] as const;
export const ResourceNodeIdSchema = z.enum(RESOURCE_NODE_IDS);
export type ResourceNodeId = z.infer<typeof ResourceNodeIdSchema>;

export const CHARACTER_IDS = ['rowan', 'mira'] as const;
export const CharacterIdSchema = z.enum(CHARACTER_IDS);
export type CharacterId = z.infer<typeof CharacterIdSchema>;

export const ENEMY_IDS = ['bramble_boar', 'gloam_mite', 'hollow_sentinel'] as const;
export const EnemyIdSchema = z.enum(ENEMY_IDS);
export type EnemyId = z.infer<typeof EnemyIdSchema>;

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
] as const;
export const PoiIdSchema = z.enum(POI_IDS);
export type PoiId = z.infer<typeof PoiIdSchema>;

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
