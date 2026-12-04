import { z } from 'zod';
import {
  CharacterDefinitionSchema,
  EnemyDefinitionSchema,
  HazardDefinitionSchema,
  IslandTemplateSchema,
  ItemDefinitionSchema,
  MilestoneDefinitionSchema,
  PoiTemplateSchema,
  RecipeDefinitionSchema,
  ResourceNodeDefinitionSchema,
  SkillNodeDefinitionSchema,
  StructureDefinitionSchema,
  type CharacterDefinition,
  type EnemyDefinition,
  type HazardDefinition,
  type IslandTemplate,
  type ItemDefinition,
  type MilestoneDefinition,
  type PoiTemplate,
  type RecipeDefinition,
  type ResourceNodeDefinition,
  type SkillNodeDefinition,
  type StructureDefinition,
} from './schemas';
import {
  CHARACTER_IDS,
  ENEMY_IDS,
  HAZARD_IDS,
  ISLAND_TEMPLATE_IDS,
  ITEM_IDS,
  MILESTONE_IDS,
  POI_IDS,
  RECIPE_IDS,
  RESOURCE_NODE_IDS,
  SKILL_NODE_IDS,
  STRUCTURE_IDS,
  type CharacterId,
  type EnemyId,
  type HazardId,
  type IslandTemplateId,
  type ItemId,
  type MilestoneId,
  type PoiId,
  type RecipeId,
  type ResourceNodeId,
  type SkillNodeId,
  type StructureId,
} from './ids';
import { ITEMS } from './content/items';
import { RECIPES } from './content/recipes';
import { RESOURCE_NODES } from './content/resource-nodes';
import { CHARACTERS } from './content/characters';
import { ENEMIES } from './content/enemies';
import { STRUCTURES } from './content/structures';
import { ISLAND_TEMPLATES } from './content/islands';
import { POI_TEMPLATES } from './content/pois';
import { HAZARDS } from './content/hazards';
import { SKILL_NODES } from './content/skills';
import { MILESTONES } from './content/milestones';

/**
 * Bump when content IDs or definition shapes change in a way that affects
 * saved worlds (e.g. an item removed). Additive changes do not need a bump.
 */
export const CATALOGUE_VERSION = 2;
// 2 (M13): archipelago content. New items (reed, bog_iron, frost_lichen, ice_crystal, ember_ore, obsidian,
//   reinforced_pickaxe, warming_stew), recipes (pickaxe_reinforced, iron_ingot, iron_ingot_bog, rope_reed,
//   warming_stew), nodes (mushroom_cluster, reed_bed, bog_iron_deposit, frost_lichen_patch, ice_crystal_node,
//   ember_ore_vein, obsidian_outcrop), POIs (boss_lair, final_gate) and a hazards table. Island templates gain
//   biome, hazardIds and enemyPressure; every template is generatable and `mvp` is deprecated. Item definitions
//   gain optional `grantsStatus` (herbal_tonic now grants a poison ward). Additive for saves; bumped because
//   templates are no longer 2-island-only and island content for new generator versions depends on it.

export const CatalogueSchema = z.object({
  version: z.number().int().positive(),
  items: z.array(ItemDefinitionSchema),
  recipes: z.array(RecipeDefinitionSchema),
  resourceNodes: z.array(ResourceNodeDefinitionSchema),
  characters: z.array(CharacterDefinitionSchema),
  enemies: z.array(EnemyDefinitionSchema),
  structures: z.array(StructureDefinitionSchema),
  islands: z.array(IslandTemplateSchema),
  pois: z.array(PoiTemplateSchema),
  hazards: z.array(HazardDefinitionSchema),
  skills: z.array(SkillNodeDefinitionSchema),
  milestones: z.array(MilestoneDefinitionSchema),
});
export type Catalogue = z.infer<typeof CatalogueSchema>;

export const CATALOGUE: Catalogue = {
  version: CATALOGUE_VERSION,
  items: [...ITEMS],
  recipes: [...RECIPES],
  resourceNodes: [...RESOURCE_NODES],
  characters: [...CHARACTERS],
  enemies: [...ENEMIES],
  structures: [...STRUCTURES],
  islands: [...ISLAND_TEMPLATES],
  pois: [...POI_TEMPLATES],
  hazards: [...HAZARDS],
  skills: [...SKILL_NODES],
  milestones: [...MILESTONES],
};

function byId<Id extends string, T extends { id: Id }>(rows: readonly T[]): Readonly<Record<Id, T>> {
  const out = {} as Record<Id, T>;
  for (const row of rows) out[row.id] = row;
  return out;
}

export const ITEM_BY_ID: Readonly<Record<ItemId, ItemDefinition>> = byId(ITEMS);
export const RECIPE_BY_ID: Readonly<Record<RecipeId, RecipeDefinition>> = byId(RECIPES);
export const RESOURCE_NODE_BY_ID: Readonly<Record<ResourceNodeId, ResourceNodeDefinition>> = byId(RESOURCE_NODES);
export const CHARACTER_BY_ID: Readonly<Record<CharacterId, CharacterDefinition>> = byId(CHARACTERS);
export const ENEMY_BY_ID: Readonly<Record<EnemyId, EnemyDefinition>> = byId(ENEMIES);
export const STRUCTURE_BY_ID: Readonly<Record<StructureId, StructureDefinition>> = byId(STRUCTURES);
export const ISLAND_TEMPLATE_BY_ID: Readonly<Record<IslandTemplateId, IslandTemplate>> = byId(ISLAND_TEMPLATES);
export const POI_BY_ID: Readonly<Record<PoiId, PoiTemplate>> = byId(POI_TEMPLATES);
export const HAZARD_BY_ID: Readonly<Record<HazardId, HazardDefinition>> = byId(HAZARDS);
export const SKILL_NODE_BY_ID: Readonly<Record<SkillNodeId, SkillNodeDefinition>> = byId(SKILL_NODES);
export const MILESTONE_BY_ID: Readonly<Record<MilestoneId, MilestoneDefinition>> = byId(MILESTONES);

/**
 * Validates shapes and cross-references. Returns a list of problems; empty
 * means the catalogue is consistent. Run at server boot and in tests.
 */
export function validateCatalogue(catalogue: Catalogue = CATALOGUE): string[] {
  const problems: string[] = [];
  const parsed = CatalogueSchema.safeParse(catalogue);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.push(`schema: ${issue.path.join('.')}: ${issue.message}`);
    return problems;
  }

  const expectComplete = (label: string, ids: readonly string[], rows: readonly { id: string }[]) => {
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.id)) problems.push(`${label}: duplicate id ${row.id}`);
      seen.add(row.id);
    }
    for (const id of ids) if (!seen.has(id)) problems.push(`${label}: missing definition for id ${id}`);
  };
  expectComplete('items', ITEM_IDS, catalogue.items);
  expectComplete('recipes', RECIPE_IDS, catalogue.recipes);
  expectComplete('resourceNodes', RESOURCE_NODE_IDS, catalogue.resourceNodes);
  expectComplete('characters', CHARACTER_IDS, catalogue.characters);
  expectComplete('enemies', ENEMY_IDS, catalogue.enemies);
  expectComplete('structures', STRUCTURE_IDS, catalogue.structures);
  expectComplete('islands', ISLAND_TEMPLATE_IDS, catalogue.islands);
  expectComplete('pois', POI_IDS, catalogue.pois);
  expectComplete('hazards', HAZARD_IDS, catalogue.hazards);
  expectComplete('skills', SKILL_NODE_IDS, catalogue.skills);
  expectComplete('milestones', MILESTONE_IDS, catalogue.milestones);

  const items = new Map(catalogue.items.map((i) => [i.id, i]));
  for (const item of catalogue.items) {
    const needsDurability = item.tool !== undefined || item.weaponDamage !== undefined || item.armor !== undefined;
    if (needsDurability && item.durability === undefined) problems.push(`items: ${item.id} needs durability`);
    if (needsDurability && item.stackSize !== 1) problems.push(`items: ${item.id} durable items must not stack`);
    if (item.placesStructure !== undefined && item.category !== 'kit') problems.push(`items: ${item.id} placesStructure requires category kit`);
  }

  const outputs = new Set<string>();
  for (const recipe of catalogue.recipes) {
    const out = items.get(recipe.output.itemId);
    if (out && recipe.output.quantity > out.stackSize) problems.push(`recipes: ${recipe.id} output exceeds stack size`);
    if (recipe.ingredients.some((ing) => ing.itemId === recipe.output.itemId)) problems.push(`recipes: ${recipe.id} output is also an ingredient`);
    outputs.add(recipe.output.itemId);
  }
  for (const item of catalogue.items) {
    if (item.sourceTags.includes('craft') && !outputs.has(item.id)) problems.push(`items: ${item.id} tagged craft but no recipe outputs it`);
  }

  for (const structure of catalogue.structures) {
    if (structure.kitItemId !== null) {
      const kit = items.get(structure.kitItemId);
      if (!kit) continue;
      if (kit.placesStructure !== structure.id) problems.push(`structures: ${structure.id} kit ${kit.id} places ${kit.placesStructure ?? 'nothing'}`);
    }
    if (structure.functions.includes('storage') && structure.storageSlots === null) problems.push(`structures: ${structure.id} storage needs storageSlots`);
    if (structure.functions.includes('crafting_station') && structure.station === null) problems.push(`structures: ${structure.id} crafting_station needs station`);
  }

  for (const character of catalogue.characters) {
    for (const nodeId of character.skillNodeIds) {
      const node = catalogue.skills.find((s) => s.id === nodeId);
      if (node && node.characterId !== character.id) problems.push(`characters: ${character.id} lists skill ${nodeId} owned by ${node.characterId}`);
    }
  }
  for (const skill of catalogue.skills) {
    const owner = catalogue.characters.find((c) => c.id === skill.characterId);
    if (owner && !owner.skillNodeIds.includes(skill.id)) problems.push(`skills: ${skill.id} not listed by ${skill.characterId}`);
  }

  for (const hazard of catalogue.hazards) {
    if (hazard.kind === 'vent') {
      if (hazard.telegraphSeconds + hazard.burstSeconds >= hazard.cycleSeconds) problems.push(`hazards: ${hazard.id} telegraph plus burst must be shorter than the cycle`);
      continue;
    }
    if (hazard.kind === 'pool' && hazard.radiusTiles.max < hazard.radiusTiles.min) problems.push(`hazards: ${hazard.id} bad radius range`);
    const counter = items.get(hazard.counterItemId);
    if (!counter?.grantsStatus || counter.grantsStatus.status !== hazard.counterStatus) problems.push(`hazards: ${hazard.id} counter ${hazard.counterItemId} does not grant ${hazard.counterStatus}`);
  }

  for (const island of catalogue.islands) {
    for (const hazardId of island.hazardIds) {
      if (!catalogue.hazards.some((h) => h.id === hazardId)) problems.push(`islands: ${island.id} lists unknown hazard ${hazardId}`);
    }
    for (const s of island.nodeDensityScale ?? []) {
      if (!island.resourceNodeIds.includes(s.nodeId)) problems.push(`islands: ${island.id} scales density of ${s.nodeId} which is not in resourceNodeIds`);
    }
    for (const g of island.guaranteedNodes) {
      if (!island.resourceNodeIds.includes(g.nodeId)) problems.push(`islands: ${island.id} guarantees ${g.nodeId} which is not in resourceNodeIds`);
    }
    for (const poiId of island.poiIds) {
      const poi = catalogue.pois.find((p) => p.id === poiId);
      if (poi?.guardEnemyId && !island.enemyIds.includes(poi.guardEnemyId)) problems.push(`islands: ${island.id} places ${poiId} but lacks guard ${poi.guardEnemyId}`);
    }
  }

  // 05 §12: every essential recipe must be craftable from guaranteed starter-island resources.
  const starter = catalogue.islands.find((i) => i.id === 'hearth_isle');
  if (starter) {
    const starterItems = new Set<string>();
    for (const g of starter.guaranteedNodes) {
      const node = catalogue.resourceNodes.find((n) => n.id === g.nodeId);
      node?.yields.forEach((y) => starterItems.add(y.itemId));
    }
    const essential: RecipeId[] = ['rope_basic', 'axe_primitive', 'pickaxe_stone', 'knife_field', 'club_wood', 'campfire', 'workbench', 'raft'];
    const craftable = new Set(starterItems);
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of catalogue.recipes) {
        if (!craftable.has(r.output.itemId) && r.ingredients.every((ing) => craftable.has(ing.itemId))) {
          craftable.add(r.output.itemId);
          grew = true;
        }
      }
    }
    for (const id of essential) {
      const r = catalogue.recipes.find((x) => x.id === id);
      if (r && !craftable.has(r.output.itemId)) problems.push(`balance: essential recipe ${id} not craftable from hearth_isle guaranteed nodes`);
    }
  }

  return problems;
}
