import type { ItemDefinition } from '../schemas';

const res = (
  id: ItemDefinition['id'],
  name: string,
  description: string,
  stackSize: number,
  sourceTags: string[],
  extra: Partial<ItemDefinition> = {},
): ItemDefinition => ({
  id,
  name,
  description,
  category: 'resource',
  icon: `items/resources/${id}`,
  stackSize,
  rarity: 'common',
  tags: [],
  bound: false,
  sourceTags,
  ...extra,
});

const tool = (
  id: ItemDefinition['id'],
  name: string,
  description: string,
  kind: 'axe' | 'pickaxe' | 'knife',
  tier: 1 | 2,
  durability: number,
  extra: Partial<ItemDefinition> = {},
): ItemDefinition => ({
  id,
  name,
  description,
  category: 'tool',
  icon: `items/tools/${id}`,
  stackSize: 1,
  rarity: 'common',
  tags: ['tool', kind],
  tool: { kind, tier, power: tier },
  durability,
  bound: false,
  sourceTags: ['craft'],
  ...extra,
});

/** 05_GAME_DATA §2 and §3, plus recipe outputs. */
export const ITEMS: readonly ItemDefinition[] = [
  res('branch', 'Branch', 'A dry branch. Burns well and binds easily.', 40, ['ground', 'tree'], { tags: ['wood'] }),
  res('wood_log', 'Wood Log', 'A split log, the backbone of any camp.', 30, ['tree'], { tags: ['wood'] }),
  res('flint', 'Flint', 'Sharp-edged stone for blades and sparks.', 30, ['rock']),
  res('stone', 'Stone', 'Rough stone for fire rings and foundations.', 30, ['rock']),
  res('plant_fiber', 'Plant Fiber', 'Tough strands pulled from coastal grass.', 40, ['plant'], { tags: ['fiber'] }),
  res('berry', 'Wild Berry', 'Tart and filling enough in a pinch.', 20, ['bush'], {
    category: 'food',
    food: { hunger: 10, health: 0 },
  }),
  res('mushroom', 'Field Mushroom', 'Grows in the shade. Safe to eat, barely.', 20, ['ground'], {
    category: 'food',
    food: { hunger: 8, health: 0 },
  }),
  res('herb', 'Bitter Herb', 'A pungent leaf prized by field medics.', 30, ['plant'], { category: 'ingredient', tags: ['herb'] }),
  res('raw_meat', 'Raw Meat', 'Fresh game. Cook it before eating.', 20, ['wildlife'], { category: 'ingredient' }),
  res('cooked_meat', 'Cooked Meat', 'Seared over the fire. Restores hunger and a little health.', 10, ['campfire'], {
    category: 'food',
    food: { hunger: 30, health: 10 },
  }),
  res('rope', 'Rope', 'Twisted fiber cord used in nearly every build.', 20, ['craft'], { category: 'crafting' }),
  res('iron_ore', 'Iron Ore', 'Dull red rock found beyond the starter shores.', 20, ['vein'], { rarity: 'uncommon' }),
  res('iron_ingot', 'Iron Ingot', 'Refined iron. Needed for reinforced gear.', 20, ['campfire'], {
    category: 'crafting',
    rarity: 'uncommon',
  }),
  res('reed', 'Reed', 'Hollow marsh stalks. Twists into cord when fiber runs short.', 30, ['plant'], { tags: ['fiber'] }),
  res('bog_iron', 'Bog Iron', 'Rust-coloured nodules dredged from swamp mud. Smelts like iron ore.', 20, ['vein'], { rarity: 'uncommon', tags: ['iron'] }),
  res('frost_lichen', 'Frost Lichen', 'Pale lichen that stays cold in your hand. Boils into a warming stew.', 30, ['plant'], { category: 'ingredient', tags: ['lichen'] }),
  res('ice_crystal', 'Ice Crystal', 'A clear spike that never melts. Prized by crafters.', 20, ['vein'], { category: 'rare', rarity: 'rare' }),
  res('ember_ore', 'Ember Ore', 'Black rock with a glowing seam. Warm even at night.', 20, ['vein'], { rarity: 'uncommon', tags: ['ore'] }),
  res('obsidian', 'Obsidian', 'Volcanic glass with an edge no flint can match.', 20, ['vein'], { category: 'rare', rarity: 'rare' }),
  res('ancient_shard', 'Ancient Shard', 'A humming fragment from something older than the islands.', 10, ['poi'], {
    category: 'rare',
    rarity: 'rare',
  }),

  tool('primitive_axe', 'Primitive Axe', 'Flint head lashed to a branch. Fells young trees.', 'axe', 1, 60),
  tool('stone_pickaxe', 'Stone Pickaxe', 'Breaks flint and stone from rock nodes.', 'pickaxe', 1, 60),
  tool('field_knife', 'Field Knife', 'Harvests plants cleanly. A weak weapon in a pinch.', 'knife', 1, 50, {
    weaponDamage: 8, // ASSUMPTION: 05 §3 says "weak weapon" without a number
  }),
  tool('reinforced_pickaxe', 'Reinforced Pickaxe', 'Heavier head on a braced haft. Breaks iron veins and hard ore.', 'pickaxe', 2, 120, {
    rarity: 'uncommon',
  }),
  tool('reinforced_axe', 'Reinforced Axe', 'Iron-edged axe that chops faster and lasts longer.', 'axe', 2, 120, {
    rarity: 'uncommon',
  }),
  {
    id: 'wooden_club',
    name: 'Wooden Club',
    description: 'Heavy branch bundle. Simple, reliable melee weapon.',
    category: 'weapon',
    icon: 'items/weapons/wooden_club',
    stackSize: 1,
    rarity: 'common',
    tags: ['weapon', 'melee'],
    weaponDamage: 18,
    durability: 70,
    bound: false,
    sourceTags: ['craft'],
  },
  {
    id: 'reinforced_club',
    name: 'Reinforced Club',
    description: 'Club studded with flint. Hits harder than it looks.',
    category: 'weapon',
    icon: 'items/weapons/reinforced_club',
    stackSize: 1,
    rarity: 'common',
    tags: ['weapon', 'melee'],
    weaponDamage: 24, // ASSUMPTION: not specified in 05 §3
    durability: 90, // ASSUMPTION
    bound: false,
    sourceTags: ['craft'],
  },
  {
    id: 'padded_vest',
    name: 'Padded Vest',
    description: 'Layered fiber vest. Takes the edge off a boar charge.',
    category: 'armor',
    icon: 'items/armor/padded_vest',
    stackSize: 1,
    rarity: 'common',
    tags: ['armor', 'body'],
    armor: { damageReduction: 0.1 },
    durability: 100,
    bound: false,
    sourceTags: ['craft'],
  },

  kit('campfire_kit', 'Campfire Kit', 'Stones and kindling ready to place as a campfire.', 'campfire'),
  kit('workbench_kit', 'Workbench Kit', 'Lumber and rope bundled for a workbench.', 'workbench'),
  kit('storage_box_kit', 'Storage Box Kit', 'Planks for a shared storage box.', 'storage_box'),
  kit('raft_kit', 'Raft Kit', 'Lashed logs for a raft. Place it at a shoreline dock.', 'raft_dock'),
  {
    id: 'boat_repair_kit',
    name: 'Repair Kit',
    description: 'Spare lumber and rope for patching a raft.',
    category: 'consumable',
    icon: 'items/kits/boat_repair_kit',
    stackSize: 5,
    rarity: 'common',
    tags: ['repair'],
    bound: false,
    sourceTags: ['craft'],
  },
  {
    id: 'herbal_tonic',
    name: 'Herbal Tonic',
    description: 'Bitter draught that restores health.',
    category: 'consumable',
    icon: 'items/consumables/herbal_tonic',
    stackSize: 10,
    rarity: 'common',
    tags: ['healing'],
    food: { hunger: 0, health: 30 }, // ASSUMPTION: heal amount
    // M13: the counter to poison pools; ASSUMPTION: 120 s of ward
    grantsStatus: { status: 'poison_ward', durationSeconds: 120 },
    bound: false,
    sourceTags: ['craft'],
  },
  {
    id: 'warming_stew',
    name: 'Warming Stew',
    description: 'Lichen boiled thick. Keeps the island cold out for a while.',
    category: 'consumable',
    icon: 'items/consumables/warming_stew',
    stackSize: 10,
    rarity: 'common',
    tags: ['warming'],
    food: { hunger: 15, health: 5 }, // ASSUMPTION
    // M13: the counter to the Frostglass cold; ASSUMPTION: 240 s of warmth
    grantsStatus: { status: 'warmth', durationSeconds: 240 },
    bound: false,
    sourceTags: ['craft'],
  },
];

function kit(id: ItemDefinition['id'], name: string, description: string, placesStructure: NonNullable<ItemDefinition['placesStructure']>): ItemDefinition {
  return {
    id,
    name,
    description,
    category: 'kit',
    icon: `items/kits/${id}`,
    stackSize: 5,
    rarity: 'common',
    tags: ['kit'],
    placesStructure,
    bound: false,
    sourceTags: ['craft'],
  };
}
