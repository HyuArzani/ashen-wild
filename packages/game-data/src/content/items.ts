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

  // M14 boss loot and relics (05 §14, 07 §4-§6). Relics keep category 'rare' plus the tag 'relic' (see RELIC_ITEM_IDS) so the
  // ItemCategory enum stays unchanged; all relics and warden_heart are bound, so the satchel refuses them.
  relic('relic_thorn', 'Thorn Relic', 'A ring of black thorn around a boar-tusk inset. The Final Gate has a socket shaped for it.', 'temperate'),
  relic('relic_verdant', 'Verdant Relic', 'A ring of living green around a leaf-shaped inset. The Final Gate has a socket shaped for it.', 'woodland'),
  relic('relic_mire', 'Mire Relic', 'A ring of bog-dark bone around a drop-shaped inset. The Final Gate has a socket shaped for it.', 'swamp'),
  relic('relic_rime', 'Rime Relic', 'A ring of clouded ice around a shard-shaped inset. The Final Gate has a socket shaped for it.', 'frost'),
  relic('relic_ember', 'Ember Relic', 'A ring of cooled lava around a flame-shaped inset. The Final Gate has a socket shaped for it.', 'volcanic'),
  {
    ...relic('warden_heart', "Warden's Heart", 'Still warm. Proof that the Ashen Warden has fallen.', 'completion'),
    tags: ['completion'],
  },
  res('gloam_silk', 'Gloam Silk', 'Rare fibre spun by the Gloam Mother. Light, quiet and strong.', 10, ['boss'], { category: 'crafting', rarity: 'rare', tags: ['fiber', 'boss_material'] }),
  res('salt_iron', 'Salt Iron', 'Sea-hardened iron from the Drowned Marauder. Worth two ingots to a smith.', 10, ['boss'], { category: 'crafting', rarity: 'rare', tags: ['iron', 'boss_material'] }),
  res('colossus_core', 'Colossus Core', 'The humming heart of a Hollow Colossus. Heavy enough to armour a chest.', 5, ['boss'], { category: 'crafting', rarity: 'rare', tags: ['boss_material'] }),
  res('wyrm_scale', 'Wyrm Scale', 'A plate of cooled lava that shrugs off flame.', 5, ['boss'], { category: 'crafting', rarity: 'rare', tags: ['boss_material'] }),
  res('rime_shard', 'Rime Shard', 'A splinter of the Rime Colossus. Frost creeps from it into anything it touches.', 5, ['boss'], { category: 'crafting', rarity: 'rare', tags: ['boss_material'] }),
  {
    // 05 §14 accessory (+40% vision at night). Accessory slots are M21; until then it is carried, not worn (inert).
    id: 'night_lens',
    name: 'Night Lens',
    description: 'A clouded lens from the Gloam Mother. Said to let the wearer see further after dark.',
    category: 'rare',
    icon: 'items/accessories/night_lens',
    stackSize: 1,
    rarity: 'rare',
    tags: ['accessory'],
    bound: false,
    sourceTags: ['boss'],
  },
  bossWeapon('matriarch_tusk', 'Matriarch Tusk', 'A curved tusk from the Thornback Matriarch, still sharp at the tip.', 28, 110),
  // 05: +15% attack speed (inert until M21 weapon traits)
  bossWeapon('stalker_fang', 'Stalker Fang', 'A long green fang from the Verdant Stalker. Quick in the hand.', 26, 100),
  // 05: 10% knockback (inert until M21 weapon traits)
  bossWeapon('tide_cleaver', 'Tide Cleaver', 'A salt-crusted blade that hits like a breaking wave.', 34, 140),
  // 05: burning hits; enemies have no statuses in M14, so it hits plain (logged in docs/assumptions.md)
  bossWeapon('ash_brand', 'Ash Brand', 'The Warden\'s own blade, never quite cool. Only the Ashen Warden drops it.', 38, 160),
];

/** M14: the relic items (guardian relics and the Warden's Heart). Category stays 'rare'; this list and the 'relic' tag mark them. */
export const RELIC_ITEM_IDS = ['relic_thorn', 'relic_verdant', 'relic_mire', 'relic_rime', 'relic_ember', 'warden_heart'] as const;

function relic(id: ItemDefinition['id'], name: string, description: string, biomeTag: string): ItemDefinition {
  return {
    id,
    name,
    description,
    category: 'rare',
    icon: `items/relics/${id}`,
    stackSize: 1,
    rarity: 'rare',
    tags: ['relic', biomeTag],
    bound: true,
    sourceTags: ['boss'],
  };
}

function bossWeapon(id: ItemDefinition['id'], name: string, description: string, weaponDamage: number, durability: number): ItemDefinition {
  return {
    id,
    name,
    description,
    category: 'weapon',
    icon: `items/weapons/${id}`,
    stackSize: 1,
    rarity: 'rare',
    tags: ['weapon', 'melee', 'boss'],
    weaponDamage,
    durability,
    bound: false,
    sourceTags: ['boss'],
  };
}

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
