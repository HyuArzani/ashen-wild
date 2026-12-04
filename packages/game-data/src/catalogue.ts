import { z } from 'zod';
import {
  BossDefinitionSchema,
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
  type BossDefinition,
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
  BOSS_IDS,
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
  type BossId,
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
import { BOSSES } from './content/bosses';

export { BOSS_RULES } from './content/bosses';
export { RELIC_ITEM_IDS } from './content/items';

/**
 * Bump when content IDs or definition shapes change in a way that affects
 * saved worlds (e.g. an item removed). Additive changes do not need a bump.
 */
export const CATALOGUE_VERSION = 3;
// 3 (M14): bosses table (9 bosses of pool A with attacks, phases, arena, drops, relics, roaming specs), enemy charred_boar,
//   items relic_thorn, relic_verdant, relic_mire, relic_rime, relic_ember, warden_heart (bound), gloam_silk, night_lens,
//   salt_iron, tide_cleaver, colossus_core, matriarch_tusk, stalker_fang, wyrm_scale, rime_shard, ash_brand.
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
  /** M14 */
  bosses: z.array(BossDefinitionSchema),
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
  bosses: [...BOSSES],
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
export const BOSS_BY_ID: Readonly<Record<BossId, BossDefinition>> = byId(BOSSES);

/** M14 (D1): the guardian of an island is the pool-A guardian of its template's biome. */
export function guardianForTemplate(templateId: IslandTemplateId): BossId {
  const biome = ISLAND_TEMPLATE_BY_ID[templateId].biome;
  const boss = BOSSES.find((b) => b.kind === 'guardian' && b.biomes.includes(biome));
  if (!boss) throw new Error(`no guardian for biome ${biome}`);
  return boss.id;
}

/** M14: the relic a guardian drops on its first kill per world, or null for roaming and final bosses. */
export const relicOfBoss = (bossId: BossId): ItemId | null => BOSS_BY_ID[bossId].relicItemId;

/** M14: the boss whose first kill grants this relic, or null when the item is not a guardian relic. */
export function bossOfRelic(itemId: string): BossId | null {
  return BOSSES.find((b) => b.relicItemId === itemId)?.id ?? null;
}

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
  expectComplete('bosses', BOSS_IDS, catalogue.bosses);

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

  problems.push(...validateBosses(catalogue, items));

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

/** M14 boss cross-references (02 §20, 05 §13-§14). */
function validateBosses(catalogue: Catalogue, items: ReadonlyMap<string, ItemDefinition>): string[] {
  const problems: string[] = [];
  const attackOwner = new Map<string, string>();
  for (const boss of catalogue.bosses) {
    const p = (msg: string) => problems.push(`bosses: ${boss.id} ${msg}`);
    const attackIds = new Set(boss.attacks.map((a) => a.id));
    if (attackIds.size !== boss.attacks.length) p('has duplicate attack ids');
    for (const a of boss.attacks) {
      const owner = attackOwner.get(a.id);
      if (owner !== undefined && owner !== boss.id) p(`attack ${a.id} is also used by ${owner}`);
      attackOwner.set(a.id, boss.id);
      for (const s of a.summons) if (!catalogue.enemies.some((e) => e.id === s.enemyId)) p(`attack ${a.id} summons unknown enemy ${s.enemyId}`);
      if (a.summonsEcho && boss.kind !== 'final') p(`attack ${a.id} calls echoes but only the final boss may`);
    }
    // phases: the first is full health, thresholds strictly fall, every attack id exists and every attack is used somewhere
    const first = boss.phases[0];
    if (first && first.healthFraction !== 1) p('phase 0 must start at healthFraction 1');
    for (let i = 1; i < boss.phases.length; i += 1) {
      const prev = boss.phases[i - 1];
      const cur = boss.phases[i];
      if (prev && cur && cur.healthFraction >= prev.healthFraction) p(`phase ${i} threshold must be below phase ${i - 1}`);
      if (cur && cur.staggerSeconds <= 0) p(`phase ${i} must stagger`);
    }
    const used = new Set<string>();
    for (const [i, ph] of boss.phases.entries()) {
      for (const id of ph.attackIds) {
        if (!attackIds.has(id)) p(`phase ${i} lists attack ${id} it does not define`);
        used.add(id);
      }
      for (const s of ph.summons) if (!catalogue.enemies.some((e) => e.id === s.enemyId)) p(`phase ${i} summons unknown enemy ${s.enemyId}`);
    }
    for (const id of attackIds) if (!used.has(id)) p(`attack ${id} is in no phase`);
    for (const d of boss.drops) if (!items.has(d.itemId)) p(`drops unknown item ${d.itemId}`);
    // kind-specific rules
    if (boss.kind === 'guardian') {
      if (boss.biomes.length !== 1) p('a guardian guards exactly one biome');
      const relic = boss.relicItemId === null ? undefined : items.get(boss.relicItemId);
      if (!relic) p('a guardian needs a relicItemId');
      else if (!relic.bound || !relic.tags.includes('relic')) p(`relic ${relic.id} must be bound and tagged relic`);
    } else if (boss.relicItemId !== null) p('only guardians drop a relic');
    if (boss.kind === 'roaming' && boss.roaming === null) p('a roaming boss needs a roaming spec');
    if (boss.kind !== 'roaming' && boss.roaming !== null) p('only roaming bosses have a roaming spec');
    if (boss.kind === 'final') {
      if (boss.uniqueWeaponPool.length === 0) p('the final boss needs a uniqueWeaponPool');
      for (const id of boss.uniqueWeaponPool) if (items.get(id)?.weaponDamage === undefined) p(`uniqueWeaponPool item ${id} is not a weapon`);
    } else if (boss.uniqueWeaponPool.length > 0) p('only the final boss has a uniqueWeaponPool');
  }
  // D1: exactly one guardian per island biome, so every template has its guardian
  for (const island of catalogue.islands) {
    const guardians = catalogue.bosses.filter((b) => b.kind === 'guardian' && b.biomes.includes(island.biome));
    if (guardians.length !== 1) problems.push(`bosses: biome ${island.biome} (${island.id}) has ${guardians.length} guardians, want 1`);
  }
  if (catalogue.bosses.filter((b) => b.kind === 'final').length !== 1) problems.push('bosses: want exactly one final boss');
  return problems;
}
