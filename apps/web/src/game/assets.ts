import type { IslandBiome, ResourceNodeId } from '@ashen/game-data';
import type { TerrainTile } from '@ashen/worldgen';
import { BOSS_SPRITE } from './boss/bossView';
import { BIOME_GROUND_TILES, GROUND_SETS, TREE_SKINS, type AssetScope, type BiomeGroundTile, type GroundSet, type TreeSkin } from './biome';

/**
 * Vector asset manifest (03 §6, §12). Every texture key the scene uses maps
 * here to its SVG master under /assets and its display size in world units
 * (TILE = 32). Masters are authored at the style-guide canvases and
 * rasterised at `TEX_SCALE`× the display size so they stay crisp at the
 * gameplay zoom (1×–2.5×); sprites are drawn at `1 / TEX_SCALE`.
 */
export const TEX_SCALE = 2;

export interface AssetEntry {
  url: string;
  /** Display size in world units; the raster is TEX_SCALE× larger. */
  width: number;
  height: number;
  /** Loaded only when the island needs it (its biome set, its hazards, its POIs); absent means always loaded. */
  scope?: AssetScope;
}

const ROOT = '/assets';

export const TEX = {
  terrain: 'terrain_tiles',
  /** One composed tileset per ground set; the base set keeps the original key. */
  terrainSet: (set: GroundSet): string => (set === 'base' ? 'terrain_tiles' : `terrain_tiles_${set}`),
  shoreFoam: 'tile_shore_foam',
  playerShadow: 'fx_shadow',
  dock: 'prop_dock',
  poi: 'prop_poi',
  cache: 'prop_cache',
  waystone: 'prop_waystone',
  waystoneGlow: 'prop_waystone_glow',
  bossLair: 'prop_boss_lair',
  finalGate: 'prop_final_gate',
  poisonPool: 'hazard_poison_pool',
  ventDormant: 'hazard_heat_vent',
  ventBurst: 'hazard_heat_vent_burst',
  light: 'fx_light',
  soft: 'fx_soft',
  dot: 'fx_dot',
  leaf: 'fx_leaf',
  chip: 'fx_chip',
  campfireFlame: 'fx_campfire_flame',
  tile: (tile: TerrainTile, set: GroundSet = 'base'): string => (set === 'base' ? `tile_${tile}` : `tile_${tile}_${set}`),
  /** Tree art for a skin; the ash skin is the original `young_tree` node texture. */
  tree: (skin: TreeSkin, depleted = false): string => (skin === 'ash' ? (depleted ? 'node_young_tree_depleted' : 'node_young_tree') : `tree_${skin}${depleted ? '_depleted' : ''}`),
  node: (id: ResourceNodeId): string => `node_${id}`,
  nodeDepleted: (id: ResourceNodeId): string => `node_${id}_depleted`,
  player: (characterId: string): string => `player_${characterId}`,
  enemy: (enemyId: string): string => `enemy_${enemyId}`,
  structure: (structureId: string): string => `structure_${structureId}`,
  /** M14: one texture per boss costume (phase), the final gate's open state and the lingering zone art. */
  boss: (bossId: string, costume: number): string => `boss_${bossId}_${costume}`,
  finalGateOpen: 'prop_final_gate_open',
  zoneThorn: 'fx_bz_thorn_row',
  zoneShard: 'fx_bz_shard_wall',
  zoneFire: 'fx_bz_fire_trail',
  zonePool: 'fx_bz_poison_pool',
  zoneVent: 'fx_bz_vent',
  zoneVentBurst: 'fx_bz_vent_burst',
  /** Relic icon drawn in a gate socket (guardian relics only). */
  relic: (itemId: string): string => `relic_${itemId}`,
} as const;

const node = (id: ResourceNodeId, file: string, width: number, height: number, scoped = false): [string, AssetEntry][] => {
  const scope: Pick<AssetEntry, 'scope'> = scoped ? { scope: { node: id } } : {};
  return [
    [TEX.node(id), { url: `${ROOT}/environment/nodes/${file}.svg`, width, height, ...scope }],
    [TEX.nodeDepleted(id), { url: `${ROOT}/environment/nodes/${file}_depleted.svg`, width, height, ...scope }],
  ];
};

/** Ground file stems per set (art handoff M13): murk = swamp, frost = frost, cinder = volcanic; base is Hearth and Greenveil. */
const GROUND_FILES: Readonly<Record<GroundSet, Readonly<Record<BiomeGroundTile, string>>>> = {
  base: { grass: 'forest_grass_a', forest_floor: 'forest_floor_a', sand: 'sand_a', rock: 'rock_ground_a' },
  murk: { grass: 'murk_grass_a', forest_floor: 'murk_floor_a', sand: 'murk_sand_a', rock: 'murk_rock_a' },
  frost: { grass: 'frost_grass_a', forest_floor: 'frost_floor_a', sand: 'frost_sand_a', rock: 'frost_rock_a' },
  cinder: { grass: 'cinder_grass_a', forest_floor: 'cinder_floor_a', sand: 'cinder_sand_a', rock: 'cinder_rock_a' },
};

const groundEntries = (): [string, AssetEntry][] =>
  GROUND_SETS.flatMap((set) =>
    BIOME_GROUND_TILES.map((tile): [string, AssetEntry] => [TEX.tile(tile, set), { url: `${ROOT}/environment/ground/${GROUND_FILES[set][tile]}.svg`, width: 32, height: 32, scope: { groundSet: set } }]),
  );

const TREE_FILES: Readonly<Record<TreeSkin, string>> = { ash: 'ash_tree', mangrove: 'mangrove_tree', frost_pine: 'frost_pine', charred: 'charred_tree' };

/** 192×256 masters → 48×64, foot at y=236 of 256 on every skin. */
const treeEntries = (): [string, AssetEntry][] =>
  TREE_SKINS.flatMap((skin): [string, AssetEntry][] => [
    [TEX.tree(skin), { url: `${ROOT}/environment/trees/${TREE_FILES[skin]}_full.svg`, width: 48, height: 64, scope: { treeSkin: skin } }],
    [TEX.tree(skin, true), { url: `${ROOT}/environment/trees/${TREE_FILES[skin]}_depleted.svg`, width: 48, height: 64, scope: { treeSkin: skin } }],
  ]);

/** Guardian costume files in order (art handoff M14); each master is 4x its display size and the anchor is the foot line. */
const GUARDIAN_FILES: Readonly<Record<string, { dir: string; stem: string; costumes: number; biome: IslandBiome }>> = {
  thornback_matriarch: { dir: 'thornback_matriarch', stem: 'matriarch', costumes: 2, biome: 'temperate' },
  verdant_stalker: { dir: 'verdant_stalker', stem: 'stalker', costumes: 2, biome: 'woodland' },
  mire_hulk: { dir: 'mire_hulk', stem: 'hulk', costumes: 2, biome: 'swamp' },
  rime_colossus: { dir: 'rime_colossus', stem: 'colossus', costumes: 3, biome: 'frost' },
  ember_wyrm: { dir: 'ember_wyrm', stem: 'wyrm', costumes: 3, biome: 'volcanic' },
};

const bossEntry = (bossId: string, file: string, scope?: AssetScope): AssetEntry => {
  const spec = BOSS_SPRITE[bossId];
  if (!spec) throw new Error(`no sprite spec for boss ${bossId}`);
  return { url: `${ROOT}/enemies/${file}`, width: spec.width, height: spec.height, ...(scope ? { scope } : {}) };
};

/** Guardian costumes load on their own island (all costumes) and on the final island (phase 1 only, for the echoes). Roaming bosses and the charred boar always load; the Warden loads with the final gate. */
const bossEntries = (): [string, AssetEntry][] => {
  const out: [string, AssetEntry][] = [];
  for (const [bossId, g] of Object.entries(GUARDIAN_FILES)) {
    for (let i = 0; i < g.costumes; i += 1) {
      out.push([TEX.boss(bossId, i), bossEntry(bossId, `${g.dir}/${g.stem}_phase${i + 1}_01.svg`, i === 0 ? { guardian: g.biome } : { bossBiome: g.biome })]);
    }
  }
  for (let i = 0; i < 3; i += 1) out.push([TEX.boss('ashen_warden', i), bossEntry('ashen_warden', `ashen_warden/warden_phase${i + 1}_01.svg`, { poi: 'final_gate' })]);
  out.push([TEX.boss('gloam_mother', 0), bossEntry('gloam_mother', 'gloam_mother/mother_idle_01.svg')]);
  out.push([TEX.boss('drowned_marauder', 0), bossEntry('drowned_marauder', 'drowned_marauder/marauder_idle_01.svg')]);
  out.push([TEX.boss('hollow_colossus', 0), bossEntry('hollow_colossus', 'hollow_colossus/colossus_idle_01.svg')]);
  return out;
};

/** Texture key → SVG. Order is irrelevant; keys are what the scene asks for. */
export const ASSET_MANIFEST: Readonly<Record<string, AssetEntry>> = Object.fromEntries([
  // ground (128 master → 32 tile): the four ground sets load one at a time, see AssetEntry.scope
  ...groundEntries(),
  // water and foam are shared by every biome
  [TEX.tile('shallow_water'), { url: `${ROOT}/environment/water/shallow_water_a.svg`, width: 32, height: 32 }],
  [TEX.tile('deep_water'), { url: `${ROOT}/environment/water/deep_water_a.svg`, width: 32, height: 32 }],
  [TEX.shoreFoam, { url: `${ROOT}/environment/water/shore_foam.svg`, width: 32, height: 32 }],
  // characters (128×160 master → 32×40)
  [TEX.player('rowan'), { url: `${ROOT}/characters/rowan/rowan_idle_01.svg`, width: 32, height: 40 }],
  [TEX.player('mira'), { url: `${ROOT}/characters/mira/mira_idle_01.svg`, width: 32, height: 40 }],
  // enemies
  [TEX.enemy('bramble_boar'), { url: `${ROOT}/enemies/bramble_boar/boar_idle_01.svg`, width: 48, height: 32 }],
  [TEX.enemy('gloam_mite'), { url: `${ROOT}/enemies/gloam_mite/mite_idle_01.svg`, width: 26, height: 24 }],
  [TEX.enemy('hollow_sentinel'), { url: `${ROOT}/enemies/hollow_sentinel/sentinel_idle_01.svg`, width: 40, height: 60 }],
  // trees (192×256 master → 48×64), one skin per biome, and nodes
  ...treeEntries(),
  // M14 bosses, the charred boar and the lingering zone art
  ...bossEntries(),
  [TEX.enemy('charred_boar'), { url: `${ROOT}/enemies/charred_boar/charred_boar_idle_01.svg`, width: 48, height: 32 }],
  [TEX.zoneThorn, { url: `${ROOT}/environment/effects/thorn_row.svg`, width: 32, height: 32, scope: { guardian: 'temperate' } }],
  [TEX.zoneShard, { url: `${ROOT}/environment/effects/shard_wall.svg`, width: 32, height: 48, scope: { guardian: 'frost' } }],
  [TEX.zoneFire, { url: `${ROOT}/environment/effects/fire_trail.svg`, width: 32, height: 32, scope: { guardian: 'volcanic' } }],
  [TEX.zonePool, { url: `${ROOT}/environment/hazards/poison_pool.svg`, width: 192, height: 192, scope: { guardian: 'swamp' } }],
  [TEX.zoneVent, { url: `${ROOT}/environment/hazards/heat_vent.svg`, width: 32, height: 64, scope: { bossBiome: 'volcanic' } }],
  [TEX.zoneVentBurst, { url: `${ROOT}/environment/hazards/heat_vent_burst.svg`, width: 32, height: 64, scope: { bossBiome: 'volcanic' } }],
  ...node('fallen_branch', 'fallen_branch', 32, 16),
  ...node('flint_rock', 'flint_rock', 36, 30),
  ...node('stone_rock', 'stone_rock', 36, 30),
  ...node('iron_vein', 'iron_vein', 36, 30),
  ...node('fiber_patch', 'fiber_patch', 32, 28),
  ...node('berry_bush', 'berry_bush', 34, 30),
  ...node('herb_patch', 'herb_patch', 30, 26),
  // M13 biome nodes: loaded only on islands that place them
  ...node('mushroom_cluster', 'mushroom_cluster', 30, 26, true),
  ...node('reed_bed', 'reed_bed', 32, 28, true),
  ...node('bog_iron_deposit', 'bog_iron_deposit', 36, 30, true),
  ...node('frost_lichen_patch', 'frost_lichen_patch', 32, 28, true),
  ...node('ice_crystal_node', 'ice_crystal_node', 36, 30, true),
  ...node('ember_ore_vein', 'ember_ore_vein', 36, 30, true),
  ...node('obsidian_outcrop', 'obsidian_outcrop', 36, 30, true),
  // structures (footprint tiles × 32, plus overhang)
  [TEX.structure('campfire'), { url: `${ROOT}/structures/campfire_base.svg`, width: 64, height: 64 }],
  [TEX.campfireFlame, { url: `${ROOT}/structures/campfire_flame.svg`, width: 24, height: 32 }],
  [TEX.structure('workbench'), { url: `${ROOT}/structures/workbench.svg`, width: 64, height: 56 }],
  [TEX.structure('storage_box'), { url: `${ROOT}/structures/storage_box.svg`, width: 64, height: 40 }],
  [TEX.structure('raft_dock'), { url: `${ROOT}/structures/raft_dock.svg`, width: 96, height: 64 }],
  // props
  [TEX.dock, { url: `${ROOT}/environment/props/dock_planks.svg`, width: 48, height: 36 }],
  [TEX.poi, { url: `${ROOT}/environment/props/ruin_marker.svg`, width: 64, height: 64 }],
  [TEX.cache, { url: `${ROOT}/environment/props/supply_cache.svg`, width: 36, height: 30 }],
  ...['relic_thorn', 'relic_verdant', 'relic_mire', 'relic_rime', 'relic_ember'].map((id): [string, AssetEntry] => [TEX.relic(id), { url: `${ROOT}/items/relics/${id}.svg`, width: 16, height: 16, scope: { poi: 'final_gate' } }]),
  [TEX.finalGateOpen, { url: `${ROOT}/environment/props/final_gate_open.svg`, width: 96, height: 128, scope: { poi: 'final_gate' } }],
  // M13 POIs: lair marker 256 master → 64×64 (foot y=240), final gate 256×512 master → 96×128 (foot y=500)
  [TEX.bossLair, { url: `${ROOT}/environment/props/boss_lair_marker.svg`, width: 64, height: 64, scope: { poi: 'boss_lair' } }],
  [TEX.finalGate, { url: `${ROOT}/environment/props/final_gate.svg`, width: 96, height: 128, scope: { poi: 'final_gate' } }],
  // M13 hazards: the pool decal is a 384 master drawn at a nominal 192 and scaled to the hazard's diameter × 1.12; the vent pair shares a 128×256 canvas (centre 64,212)
  [TEX.poisonPool, { url: `${ROOT}/environment/hazards/poison_pool.svg`, width: 192, height: 192, scope: { hazard: 'poison_pool' } }],
  [TEX.ventDormant, { url: `${ROOT}/environment/hazards/heat_vent.svg`, width: 32, height: 64, scope: { hazard: 'heat_vent' } }],
  [TEX.ventBurst, { url: `${ROOT}/environment/hazards/heat_vent_burst.svg`, width: 32, height: 64, scope: { hazard: 'heat_vent' } }],
  // waystone (256×320 master → 64×80, origin bottom centre) and its per-viewer glow overlay on the same canvas
  [TEX.waystone, { url: `${ROOT}/environment/props/waystone.svg`, width: 64, height: 80 }],
  [TEX.waystoneGlow, { url: `${ROOT}/environment/props/waystone_glow.svg`, width: 64, height: 80 }],
]);

/** Discovered-map icon art (03 §8 POIs), separate from in-world sprites. Not loaded by the scene. */
export const MAP_ICON_MANIFEST: Readonly<Record<'campfire' | 'dock' | 'poi' | 'player' | 'spawn' | 'cache' | 'waystone' | 'checkpoint' | 'boss_lair' | 'final_gate' | 'roaming_boss' | 'guardian_alive' | 'guardian_defeated' | 'final_gate_open', AssetEntry>> = {
  campfire: { url: `${ROOT}/ui/map_icons/campfire.svg`, width: 24, height: 24 },
  dock: { url: `${ROOT}/ui/map_icons/dock.svg`, width: 24, height: 24 },
  poi: { url: `${ROOT}/ui/map_icons/poi_ruin.svg`, width: 24, height: 24 },
  player: { url: `${ROOT}/ui/map_icons/player.svg`, width: 24, height: 24 },
  spawn: { url: `${ROOT}/ui/map_icons/spawn.svg`, width: 24, height: 24 },
  cache: { url: `${ROOT}/ui/map_icons/cache.svg`, width: 24, height: 24 },
  waystone: { url: `${ROOT}/ui/map_icons/waystone.svg`, width: 24, height: 24 },
  /** Badge, not a disc: the pin tip is at (12, 20.5) in display units and sits on the top edge of the checkpoint's own icon. */
  checkpoint: { url: `${ROOT}/ui/map_icons/checkpoint.svg`, width: 24, height: 24 },
  boss_lair: { url: `${ROOT}/ui/map_icons/boss_lair.svg`, width: 24, height: 24 },
  final_gate: { url: `${ROOT}/ui/map_icons/final_gate.svg`, width: 24, height: 24 },
  roaming_boss: { url: `${ROOT}/ui/map_icons/roaming_boss.svg`, width: 24, height: 24 },
  guardian_alive: { url: `${ROOT}/ui/map_icons/guardian_alive.svg`, width: 24, height: 24 },
  guardian_defeated: { url: `${ROOT}/ui/map_icons/guardian_defeated.svg`, width: 24, height: 24 },
  final_gate_open: { url: `${ROOT}/ui/map_icons/final_gate_open.svg`, width: 24, height: 24 },
};

/** HUD status icons (24×24 masters, drawn about 18 px on the charcoal HUD). Decorative: the chip text carries the meaning. */
export const STATUS_ICON_URL: Readonly<Record<'poisoned' | 'cold' | 'warded' | 'warm' | 'slowed' | 'burning', string>> = {
  slowed: `${ROOT}/ui/status/slowed.svg`,
  burning: `${ROOT}/ui/status/burning.svg`,
  poisoned: `${ROOT}/ui/status/poisoned.svg`,
  cold: `${ROOT}/ui/status/cold.svg`,
  warded: `${ROOT}/ui/status/warded.svg`,
  warm: `${ROOT}/ui/status/warm.svg`,
};

/** Pin tip of the checkpoint badge in display units (24×24). */
export const CHECKPOINT_BADGE_TIP = { x: 12, y: 20.5 } as const;

/** Raster size to request from the SVG loader for a manifest entry. */
export const rasterSize = (entry: AssetEntry): { width: number; height: number } => ({ width: entry.width * TEX_SCALE, height: entry.height * TEX_SCALE });
