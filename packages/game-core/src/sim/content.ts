import type { HarvestNodeInfo } from '../harvest';
import type { ItemInfo } from '../items';
import type { ItemStack } from '../state';

/**
 * Structural content contracts for the simulation. @ashen/game-data
 * definitions satisfy these; the sim never imports the catalogue, so the
 * same rules run on the client stand-in and the authoritative server.
 */

export type RecipeUnlockInfo =
  | { kind: 'default' }
  | { kind: 'milestone'; milestoneId: string }
  | { kind: 'poi_discovered'; poiId: string }
  | { kind: 'item_discovered'; itemId: string };

export interface RecipeInfo {
  id: string;
  output: ItemStack;
  ingredients: readonly ItemStack[];
  station: 'hand' | 'campfire' | 'workbench';
  unlock: RecipeUnlockInfo;
  craftTimeSeconds: number;
}

export interface StructureInfo {
  id: string;
  name?: string | undefined;
  footprint: { width: number; height: number };
  functions: readonly string[];
  station: 'hand' | 'campfire' | 'workbench' | null;
  storageSlots: number | null;
  kitItemId: string | null;
  lightRadiusUnits: number | null;
}

export type SkillEffectInfo =
  | { kind: 'harvest_speed'; resourceTag: string; multiplier: number }
  | { kind: 'durability_preserve_chance'; chance: number }
  | { kind: 'reveal_nodes'; nodeTags: readonly string[]; radiusUnits: number }
  | { kind: 'healing_item_effect'; multiplier: number }
  | { kind: 'active_duration'; multiplier: number };

export interface SkillInfo {
  id: string;
  characterId: string;
  name?: string | undefined;
  cost: number;
  effect: SkillEffectInfo;
}

export interface EnemyDropInfo {
  itemId: string;
  min: number;
  max: number;
  chance: number;
}

export interface EnemyInfo {
  id: string;
  name?: string | undefined;
  behavior: 'charger' | 'lunger' | 'guardian';
  health: number;
  damage: number;
  moveSpeed: number;
  detectRangeUnits: number;
  attackRangeUnits: number;
  attackCooldownSeconds: number;
  telegraphSeconds: number;
  recoverySeconds: number;
  leashRangeUnits: number;
  retreatBelowHealthFraction: number | null;
  drops: readonly EnemyDropInfo[];
  skillPointsOnFirstKill: number;
}

export interface CharacterInfo {
  id: string;
  passive: { effect: { kind: 'harvest_speed'; resourceTag: string; multiplier: number } | { kind: 'healing_item_effect'; multiplier: number } };
  active: {
    cooldownSeconds: number;
    staminaCost: number;
    effect:
      | { kind: 'quick_harvest'; durationSeconds: number; speedMultiplier: number; bonusYield: number }
      | { kind: 'healing_zone'; durationSeconds: number; radiusUnits: number; healthPerSecond: number };
  };
  meleeDamageMultiplier: number;
  skillNodeIds: readonly string[];
  startingKit: readonly ItemStack[];
}

export interface MilestoneInfo {
  id: string;
  skillPoints: number;
}

export interface SimContent {
  item(id: string): ItemInfo | undefined;
  node(id: string): HarvestNodeInfo | undefined;
  recipe(id: string): RecipeInfo | undefined;
  recipes(): readonly RecipeInfo[];
  structure(id: string): StructureInfo | undefined;
  enemy(id: string): EnemyInfo | undefined;
  character(id: string): CharacterInfo | undefined;
  milestone(id: string): MilestoneInfo | undefined;
  skill(id: string): SkillInfo | undefined;
}
