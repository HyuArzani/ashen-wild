import { z } from 'zod';
import {
  AfflictionIdSchema,
  BossAttackIdSchema,
  BossIdSchema,
  BossKindSchema,
  BossZoneKindSchema,
  CharacterIdSchema,
  EnemyIdSchema,
  TelegraphShapeSchema,
  HazardIdSchema,
  IslandBiomeSchema,
  IslandTemplateIdSchema,
  ItemIdSchema,
  MilestoneIdSchema,
  PoiIdSchema,
  RecipeIdSchema,
  ResourceNodeIdSchema,
  SkillNodeIdSchema,
  StationIdSchema,
  StructureIdSchema,
  ToolKindSchema,
} from './ids';

/** Definition schemas for authored content. Everything is data; no behaviour. */

const name = z.string().min(1).max(40);
const description = z.string().min(1).max(240);
const count = z.number().int().min(1);
const range = z.object({ min: count, max: count }).refine((r) => r.max >= r.min, 'max < min');

export const ItemCategorySchema = z.enum([
  'resource',
  'food',
  'ingredient',
  'crafting',
  'rare',
  'tool',
  'weapon',
  'armor',
  'consumable',
  'kit',
]);
export type ItemCategory = z.infer<typeof ItemCategorySchema>;

export const RaritySchema = z.enum(['common', 'uncommon', 'rare']);

/** M13 timed player statuses granted by consumables and checked by hazards (05 §9). */
export const PlayerStatusIdSchema = z.enum(['poison_ward', 'warmth']);
export type PlayerStatusId = z.infer<typeof PlayerStatusIdSchema>;

export const ItemDefinitionSchema = z.object({
  id: ItemIdSchema,
  name,
  description,
  category: ItemCategorySchema,
  /** Icon atlas key, see 03_ART_STYLE_GUIDE §12 naming. */
  icon: z.string().min(1),
  stackSize: count.max(99),
  rarity: RaritySchema,
  tags: z.array(z.string().min(1)),
  tool: z.object({ kind: ToolKindSchema, tier: z.number().int().min(1).max(3), power: z.number().positive() }).optional(),
  /** Max durability for tools/weapons/armor. Required when tool, weaponDamage or armor is set. */
  durability: count.optional(),
  weaponDamage: z.number().positive().optional(),
  armor: z.object({ damageReduction: z.number().min(0).max(1) }).optional(),
  food: z.object({ hunger: z.number().min(0), health: z.number().min(0) }).optional(),
  /** M13: eating or drinking this item also starts a timed status. Re-use refreshes (does not stack) the timer. */
  grantsStatus: z.object({ status: PlayerStatusIdSchema, durationSeconds: z.number().positive() }).optional(),
  /** Kits are consumed on placement to create this structure. */
  placesStructure: StructureIdSchema.optional(),
  /** Bound items are never dropped into a death cache. */
  bound: z.boolean(),
  sourceTags: z.array(z.string().min(1)),
});
export type ItemDefinition = z.infer<typeof ItemDefinitionSchema>;

export const ItemQuantitySchema = z.object({ itemId: ItemIdSchema, quantity: count });
export type ItemQuantity = z.infer<typeof ItemQuantitySchema>;

export const RecipeUnlockSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('default') }),
  z.object({ kind: z.literal('milestone'), milestoneId: MilestoneIdSchema }),
  z.object({ kind: z.literal('poi_discovered'), poiId: PoiIdSchema }),
  z.object({ kind: z.literal('item_discovered'), itemId: ItemIdSchema }),
]);
export type RecipeUnlock = z.infer<typeof RecipeUnlockSchema>;

export const RecipeDefinitionSchema = z
  .object({
    id: RecipeIdSchema,
    output: ItemQuantitySchema,
    ingredients: z.array(ItemQuantitySchema).min(1),
    station: StationIdSchema,
    unlock: RecipeUnlockSchema,
    craftTimeSeconds: z.number().min(0),
  })
  .refine(
    (r) => new Set(r.ingredients.map((i) => i.itemId)).size === r.ingredients.length,
    'duplicate ingredient itemId',
  );
export type RecipeDefinition = z.infer<typeof RecipeDefinitionSchema>;

export const ToolRequirementSchema = z.object({ kind: ToolKindSchema, tier: z.number().int().min(1) });

export const ResourceRespawnSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('never') }),
  z.object({ kind: z.literal('timer'), seconds: z.number().positive() }),
]);

export const ResourceNodeDefinitionSchema = z.object({
  id: ResourceNodeIdSchema,
  name,
  yields: z.array(z.object({ itemId: ItemIdSchema, min: z.number().int().min(0), max: count })).min(1),
  requiredTool: ToolRequirementSchema.nullable(),
  /** Using this tool kind multiplies yield (rounded down, min 1). */
  bonusTool: z.object({ kind: ToolKindSchema, yieldMultiplier: z.number().min(1) }).nullable(),
  /** ASSUMPTION: harvests before the node is depleted. */
  harvests: count,
  harvestSeconds: z.number().positive(),
  respawn: ResourceRespawnSchema,
  /** Resource tags used by character passives, e.g. 'wood'. */
  tags: z.array(z.string().min(1)),
});
export type ResourceNodeDefinition = z.infer<typeof ResourceNodeDefinitionSchema>;

export const PassiveEffectSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('harvest_speed'), resourceTag: z.string().min(1), multiplier: z.number().positive() }),
  z.object({ kind: z.literal('healing_item_effect'), multiplier: z.number().positive() }),
]);

export const ActiveEffectSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('quick_harvest'),
    durationSeconds: z.number().positive(),
    speedMultiplier: z.number().positive(),
    bonusYield: z.number().int().min(0),
  }),
  z.object({
    kind: z.literal('healing_zone'),
    durationSeconds: z.number().positive(),
    radiusUnits: z.number().positive(),
    healthPerSecond: z.number().positive(),
  }),
]);

export const CharacterDefinitionSchema = z.object({
  id: CharacterIdSchema,
  name,
  title: name,
  description,
  passive: z.object({ name, description, effect: PassiveEffectSchema }),
  active: z.object({
    name,
    description,
    cooldownSeconds: z.number().positive(),
    staminaCost: z.number().min(0),
    effect: ActiveEffectSchema,
  }),
  meleeDamageMultiplier: z.number().positive(),
  startingKit: z.array(ItemQuantitySchema),
  skillNodeIds: z.array(SkillNodeIdSchema).min(3),
});
export type CharacterDefinition = z.infer<typeof CharacterDefinitionSchema>;

export const EnemyBehaviorSchema = z.enum(['charger', 'lunger', 'guardian']);

export const EnemyDefinitionSchema = z.object({
  id: EnemyIdSchema,
  name,
  description,
  behavior: EnemyBehaviorSchema,
  health: z.number().positive(),
  damage: z.number().positive(),
  /** ASSUMPTION fields below: tuning starting points in world units / seconds. */
  moveSpeed: z.number().positive(),
  detectRangeUnits: z.number().positive(),
  attackRangeUnits: z.number().positive(),
  attackCooldownSeconds: z.number().positive(),
  telegraphSeconds: z.number().positive(),
  recoverySeconds: z.number().positive(),
  leashRangeUnits: z.number().positive(),
  /** Retreat when health falls below this fraction; null = never retreats. */
  retreatBelowHealthFraction: z.number().min(0).max(1).nullable(),
  drops: z.array(z.object({ itemId: ItemIdSchema, min: z.number().int().min(0), max: count, chance: z.number().min(0).max(1) })),
  skillPointsOnFirstKill: z.number().int().min(0),
  mvp: z.boolean(),
});
export type EnemyDefinition = z.infer<typeof EnemyDefinitionSchema>;

export const StructureFunctionSchema = z.enum(['cooking', 'light', 'camp_anchor', 'crafting_station', 'storage', 'travel']);

export const StructureDefinitionSchema = z.object({
  id: StructureIdSchema,
  name,
  description,
  footprint: z.object({ width: count, height: count }),
  functions: z.array(StructureFunctionSchema).min(1),
  station: StationIdSchema.nullable(),
  storageSlots: count.nullable(),
  /** Item consumed to place this structure; null = placed by a world/travel flow. */
  kitItemId: ItemIdSchema.nullable(),
  lightRadiusUnits: z.number().positive().nullable(),
});
export type StructureDefinition = z.infer<typeof StructureDefinitionSchema>;

export const ThreatLevelSchema = z.enum(['low', 'low_medium', 'medium', 'medium_high', 'high']);
export type ThreatLevelValue = z.infer<typeof ThreatLevelSchema>;

export const IslandTemplateSchema = z.object({
  id: IslandTemplateIdSchema,
  name,
  theme: description,
  /** M13: selects the ground art sub-palette on the client; terrain classes and collision are unchanged. */
  biome: IslandBiomeSchema,
  threat: ThreatLevelSchema,
  sizeTiles: range,
  resourceNodeIds: z.array(ResourceNodeIdSchema).min(1),
  /** Minimum node counts the generator must guarantee (05 §12, 02 §3 constraints). */
  guaranteedNodes: z.array(z.object({ nodeId: ResourceNodeIdSchema, min: count })),
  enemyIds: z.array(EnemyIdSchema),
  poiIds: z.array(PoiIdSchema),
  /** ASSUMPTION: radius in tiles around spawn where no enemy zone may be placed. */
  spawnSafeRadiusTiles: count,
  /** M13: roaming enemy zones scale with this (1 = Hearth), so pressure rises along the plan. ASSUMPTION values in content. */
  enemyPressure: z.number().positive(),
  /** M13: per-node density multipliers (default 1), e.g. sparse trees on Cinder. */
  nodeDensityScale: z.array(z.object({ nodeId: ResourceNodeIdSchema, scale: z.number().positive() })).optional(),
  /** M13: hazards that apply on this island (placed ones are listed in island metadata; ambient ones such as `cold` are island-wide). */
  hazardIds: z.array(HazardIdSchema),
  /** @deprecated M13: all five templates are generatable, so this is always true. Kept so older client code still compiles; use ISLAND_TEMPLATE_IDS. */
  mvp: z.boolean(),
});
export type IslandTemplate = z.infer<typeof IslandTemplateSchema>;

export const PoiRewardSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('loot'), items: z.array(ItemQuantitySchema).min(1) }),
  z.object({ kind: z.literal('recipe_clue'), recipeId: RecipeIdSchema }),
  z.object({ kind: z.literal('map_reveal'), radiusCells: count }),
  z.object({ kind: z.literal('resource_node'), nodeId: ResourceNodeIdSchema }),
  /** 2.0: interacting sets the player's checkpoint (05 §15). Range is in world units. */
  z.object({ kind: z.literal('checkpoint'), activationRangeUnits: count }),
  /** M13: the guardian arena. Kept clear of nodes, zones, docks and hazards; empty until M14. */
  z.object({ kind: z.literal('boss_arena'), arenaRadiusTiles: count }),
  /** M13: sealed monolith on the final island; inert until M14. */
  z.object({ kind: z.literal('final_gate') }),
]);

export const PoiTemplateSchema = z.object({
  id: PoiIdSchema,
  name,
  description,
  reward: PoiRewardSchema,
  guardEnemyId: EnemyIdSchema.nullable(),
  /** ASSUMPTION: minimum tile distance between POIs of any type. */
  minSpacingTiles: count,
  footprintTiles: z.object({ width: count, height: count }),
  /** M13: minimum tile distance from every dock (lairs sit far from the shore). */
  minDockDistanceTiles: count.optional(),
  mvp: z.boolean(),
});
export type PoiTemplate = z.infer<typeof PoiTemplateSchema>;

export const SkillEffectSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('harvest_speed'), resourceTag: z.string().min(1), multiplier: z.number().positive() }),
  z.object({ kind: z.literal('durability_preserve_chance'), chance: z.number().min(0).max(1) }),
  z.object({ kind: z.literal('reveal_nodes'), nodeTags: z.array(z.string().min(1)).min(1), radiusUnits: z.number().positive() }),
  z.object({ kind: z.literal('healing_item_effect'), multiplier: z.number().positive() }),
  z.object({ kind: z.literal('active_duration'), multiplier: z.number().positive() }),
]);

export const SkillNodeDefinitionSchema = z.object({
  id: SkillNodeIdSchema,
  characterId: CharacterIdSchema,
  name,
  description,
  cost: count,
  effect: SkillEffectSchema,
});
export type SkillNodeDefinition = z.infer<typeof SkillNodeDefinitionSchema>;

export const MilestoneDefinitionSchema = z.object({
  id: MilestoneIdSchema,
  name,
  description,
  skillPoints: z.number().int().min(0),
});
export type MilestoneDefinition = z.infer<typeof MilestoneDefinitionSchema>;

/**
 * M13 hazards (05 §9). Behaviour lives in game-core; this is the tuning data.
 *  - pool: a placed disc (island metadata `hazards`); damage per second while a player stands inside without the ward.
 *  - ambient: island-wide, not placed; multiplies hunger drain outside campfire light unless the player is warm.
 *  - vent: a placed disc that cycles dormant -> telegraph -> burst on a clock every client can derive
 *    (game-core `ventPhaseAt`); the counter is timing, there is no item.
 */
export const HazardDefinitionSchema = z.discriminatedUnion('kind', [
  z.object({
    id: HazardIdSchema,
    kind: z.literal('pool'),
    name,
    description,
    damagePerSecond: z.number().positive(),
    /** Item whose `grantsStatus` is the ward that makes the pool harmless. */
    counterItemId: ItemIdSchema,
    counterStatus: PlayerStatusIdSchema,
    /** Placed per island: count and radius range in tiles. */
    count: range,
    radiusTiles: range,
  }),
  z.object({
    id: HazardIdSchema,
    kind: z.literal('ambient'),
    name,
    description,
    hungerDrainMultiplier: z.number().min(1),
    counterItemId: ItemIdSchema,
    counterStatus: PlayerStatusIdSchema,
  }),
  z.object({
    id: HazardIdSchema,
    kind: z.literal('vent'),
    name,
    description,
    damage: z.number().positive(),
    /** Dormant, then `telegraphSeconds` of warning, then a `burstSeconds` burst, repeating every `cycleSeconds`. telegraphSeconds >= 0.8. */
    cycleSeconds: z.number().positive(),
    telegraphSeconds: z.number().min(0.8),
    burstSeconds: z.number().positive(),
    count: range,
    radiusTiles: range,
  }),
]);
export type HazardDefinition = z.infer<typeof HazardDefinitionSchema>;

/* ------------------------------------------------------------------------------------------------------------------ */
/* M14 bosses (02 §20, 04 §16, 05 §13). Distances are in tiles (1 tile = 32 world units), times in seconds.             */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Every attack is telegraphed for at least this long (02 §20). Enforced by the schema. */
export const MIN_TELEGRAPH_SECONDS = 0.8;

/** A timed status an attack or lingering zone applies. `magnitude`: slow = fraction of move speed removed (0.4 = 40%); poison and burn = damage per second. */
export const AfflictionSpecSchema = z.object({
  id: AfflictionIdSchema,
  durationSeconds: z.number().positive(),
  magnitude: z.number().positive(),
});
export type AfflictionSpec = z.infer<typeof AfflictionSpecSchema>;

export const SummonSpecSchema = z.object({ enemyId: EnemyIdSchema, count });
export type SummonSpec = z.infer<typeof SummonSpecSchema>;

/**
 * Where the server places an attack's area when its telegraph starts (the geometry is then fixed; it never tracks):
 *  - facing: from the boss along its facing toward the target (line, cone, pull)
 *  - self: centred on the boss (ring, zone)
 *  - target: centred on the target player's position
 *  - farthest: centred on the player farthest from the boss (vanish reappears behind them)
 *  - players: one circle under each of up to `zoneCount` living players in the arena, the rest random in the arena
 *  - arena: `zoneCount` random points inside the arena
 *  - shoreline: a line along the nearest shore (drowned_marauder Tidal Sweep)
 */
export const BossAimSchema = z.enum(['facing', 'self', 'target', 'farthest', 'players', 'arena', 'shoreline']);
export type BossAim = z.infer<typeof BossAimSchema>;

/**
 * How the boss itself moves during the attack: none; charge (runs the line during the active window); leap (lands at the zone
 * centre); vanish / burrow (untargetable for `hiddenSeconds` before the telegraph, then appears at the zone); walk (slam chain
 * steps forward between hits).
 */
export const BossMovementSchema = z.enum(['none', 'charge', 'leap', 'vanish', 'burrow', 'walk']);
export type BossMovement = z.infer<typeof BossMovementSchema>;

/** A lingering zone an attack leaves on the ground at its area (line attacks leave a line, circle attacks a circle). */
export const LeftZoneSpecSchema = z.object({
  kind: BossZoneKindSchema,
  durationSeconds: z.number().positive(),
  /** Circle radius for circle zones; a line zone takes the attack's length and width. */
  radiusTiles: z.number().positive().optional(),
  /** Damage each second a player stands inside. */
  damagePerSecond: z.number().min(0),
  /** Damage once on entering (thorn row); re-applies after `touchIntervalSeconds` while still inside. */
  touchDamage: z.number().min(0),
  touchIntervalSeconds: z.number().positive(),
  status: AfflictionSpecSchema.nullable(),
  /** Players and the boss cannot walk through it (shard wall). */
  blocksMovement: z.boolean(),
});
export type LeftZoneSpec = z.infer<typeof LeftZoneSpecSchema>;

export const BossAttackSchema = z
  .object({
    id: BossAttackIdSchema,
    name,
    shape: TelegraphShapeSchema,
    aim: BossAimSchema,
    movement: BossMovementSchema,
    /** The boss only picks this attack while its target is within this distance. */
    rangeTiles: z.number().positive(),
    /** line and pull: length and width of the rectangle from the origin along the direction. */
    lengthTiles: z.number().positive().optional(),
    widthTiles: z.number().positive().optional(),
    /** cone: reach. ring and zone: circle radius. */
    radiusTiles: z.number().positive().optional(),
    /** cone: full opening angle. */
    angleDegrees: z.number().positive().max(360).optional(),
    /** ring and zone: number of circles (Avalanche 3, Ember Rain 5 or 6, Ash Storm 3 safe circles, slam chain 3). */
    zoneCount: count,
    /** zone: the circles are SAFE spots and the damage applies everywhere else in the arena (Ash Storm). */
    safeZones: z.boolean(),
    telegraphSeconds: z.number().min(MIN_TELEGRAPH_SECONDS),
    activeSeconds: z.number().min(0),
    recoverySeconds: z.number().min(0),
    /** Per-attack cooldown from the end of its recovery. */
    cooldownSeconds: z.number().positive(),
    /** Damage per hit to each player in the area. */
    damage: z.number().min(0),
    /** Hits per attack, spread over the active window (Rake 2; slam chain 3, one per circle). */
    hits: count,
    /** Damage each second of the active window to players in the area (Ash Storm 6/s outside the safe circles). */
    damagePerSecond: z.number().min(0),
    status: AfflictionSpecSchema.nullable(),
    /** pull: tiles a player inside the area is dragged toward the boss. */
    pullTiles: z.number().positive().optional(),
    /** vanish and burrow: seconds the boss is hidden before the telegraph appears. */
    hiddenSeconds: z.number().min(0),
    leavesZone: LeftZoneSpecSchema.nullable(),
    summons: z.array(SummonSpecSchema),
    /** Warden Echo Call: summons one echo of a guardian already defeated in this world. */
    summonsEcho: z.boolean(),
  })
  .superRefine((a, ctx) => {
    const need = (field: keyof typeof a, ok: boolean) => {
      if (!ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${a.id}: shape ${a.shape} needs ${String(field)}` });
    };
    if (a.shape === 'line' || a.shape === 'pull') {
      need('lengthTiles', a.lengthTiles !== undefined);
      need('widthTiles', a.widthTiles !== undefined);
    }
    if (a.shape === 'cone') {
      need('radiusTiles', a.radiusTiles !== undefined);
      need('angleDegrees', a.angleDegrees !== undefined);
    }
    if (a.shape === 'ring' || a.shape === 'zone') need('radiusTiles', a.radiusTiles !== undefined);
    if (a.shape === 'pull') need('pullTiles', a.pullTiles !== undefined);
  });
export type BossAttack = z.infer<typeof BossAttackSchema>;

export const BossPhaseSchema = z.object({
  /** The boss enters this phase when health / maxHealth falls to or below this. Phase 0 is 1. */
  healthFraction: z.number().gt(0).max(1),
  /** Attacks available in this phase (05 §13 "P2: adds ..." is written out in full). */
  attackIds: z.array(BossAttackIdSchema).min(1),
  /** Spawned once on entering the phase, through the ordinary enemy spawn path. */
  summons: z.array(SummonSpecSchema),
  /** ember_wyrm P2: this many `ember_vent` zones open in the arena on entering the phase, until the fight ends. */
  ventZones: z.number().int().min(0),
  /** Stagger on entering the phase (05 §13: 2 s). 0 for phase 0. */
  staggerSeconds: z.number().min(0),
});
export type BossPhase = z.infer<typeof BossPhaseSchema>;

/** Roaming bosses only: when and where they appear and when they leave (05 §13). */
export const RoamingSpecSchema = z.object({
  window: z.enum(['night', 'day', 'any']),
  /** any island; shoreline (every island has one); ruins = the island holds a ruin or shrine POI (BOSS_RULES.ruinPoiIds). */
  habitat: z.enum(['any', 'shoreline', 'ruins']),
  /** dawn; dawn_after_night = the first dawn after it has seen a night; dusk. */
  departs: z.enum(['dawn', 'dawn_after_night', 'dusk']),
});
export type RoamingSpec = z.infer<typeof RoamingSpecSchema>;

export const BossDefinitionSchema = z.object({
  id: BossIdSchema,
  name,
  /** Short line under the boss bar, e.g. "Guardian of Hearth Isle". */
  title: name,
  description,
  /** One-line lore stub from 07 §2 (the wiki page grows in M16). */
  lore: description,
  kind: BossKindSchema,
  /** Guardians: the biome whose island they guard (one guardian per biome in pool A). Roaming and final: empty. */
  biomes: z.array(IslandBiomeSchema),
  health: z.number().positive(),
  /** World units per second (05 §13: guardians 80-100). */
  moveSpeed: z.number().positive(),
  /** 3-5 attacks (02 §20). */
  attacks: z.array(BossAttackSchema).min(3).max(5),
  phases: z.array(BossPhaseSchema).min(1).max(3),
  arena: z.object({ radiusTiles: count, resetSeconds: z.number().positive() }),
  /** Rolled on every kill (ordinary loot), dropped as a ground cache at the boss. */
  drops: z.array(z.object({ itemId: ItemIdSchema, min: z.number().int().min(0), max: count, chance: z.number().min(0).max(1) })),
  /** Guardians: granted on the first kill per world only. */
  relicItemId: ItemIdSchema.nullable(),
  /** Final boss: the world rolls one of these at creation; it drops on the kill. */
  uniqueWeaponPool: z.array(ItemIdSchema),
  roaming: RoamingSpecSchema.nullable(),
});
export type BossDefinition = z.infer<typeof BossDefinitionSchema>;
