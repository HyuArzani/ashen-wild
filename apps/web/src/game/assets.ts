import type { ResourceNodeId } from '@ashen/game-data';
import type { TerrainTile } from '@ashen/worldgen';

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
}

const ROOT = '/assets';

export const TEX = {
  terrain: 'terrain_tiles',
  shoreFoam: 'tile_shore_foam',
  playerShadow: 'fx_shadow',
  dock: 'prop_dock',
  poi: 'prop_poi',
  cache: 'prop_cache',
  waystone: 'prop_waystone',
  waystoneGlow: 'prop_waystone_glow',
  light: 'fx_light',
  soft: 'fx_soft',
  dot: 'fx_dot',
  leaf: 'fx_leaf',
  chip: 'fx_chip',
  campfireFlame: 'fx_campfire_flame',
  tile: (tile: TerrainTile): string => `tile_${tile}`,
  node: (id: ResourceNodeId): string => `node_${id}`,
  nodeDepleted: (id: ResourceNodeId): string => `node_${id}_depleted`,
  player: (characterId: string): string => `player_${characterId}`,
  enemy: (enemyId: string): string => `enemy_${enemyId}`,
  structure: (structureId: string): string => `structure_${structureId}`,
} as const;

const node = (id: ResourceNodeId, file: string, width: number, height: number): [string, AssetEntry][] => [
  [TEX.node(id), { url: `${ROOT}/environment/nodes/${file}.svg`, width, height }],
  [TEX.nodeDepleted(id), { url: `${ROOT}/environment/nodes/${file}_depleted.svg`, width, height }],
];

/** Texture key → SVG. Order is irrelevant; keys are what the scene asks for. */
export const ASSET_MANIFEST: Readonly<Record<string, AssetEntry>> = Object.fromEntries([
  // ground + water (128 master → 32 tile)
  [TEX.tile('grass'), { url: `${ROOT}/environment/ground/forest_grass_a.svg`, width: 32, height: 32 }],
  [TEX.tile('forest_floor'), { url: `${ROOT}/environment/ground/forest_floor_a.svg`, width: 32, height: 32 }],
  [TEX.tile('sand'), { url: `${ROOT}/environment/ground/sand_a.svg`, width: 32, height: 32 }],
  [TEX.tile('rock'), { url: `${ROOT}/environment/ground/rock_ground_a.svg`, width: 32, height: 32 }],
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
  // trees (192×256 master → 48×64) and nodes
  [TEX.node('young_tree'), { url: `${ROOT}/environment/trees/ash_tree_full.svg`, width: 48, height: 64 }],
  [TEX.nodeDepleted('young_tree'), { url: `${ROOT}/environment/trees/ash_tree_depleted.svg`, width: 48, height: 64 }],
  ...node('fallen_branch', 'fallen_branch', 32, 16),
  ...node('flint_rock', 'flint_rock', 36, 30),
  ...node('stone_rock', 'stone_rock', 36, 30),
  ...node('iron_vein', 'iron_vein', 36, 30),
  ...node('fiber_patch', 'fiber_patch', 32, 28),
  ...node('berry_bush', 'berry_bush', 34, 30),
  ...node('herb_patch', 'herb_patch', 30, 26),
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
  // waystone (256×320 master → 64×80, origin bottom centre) and its per-viewer glow overlay on the same canvas
  [TEX.waystone, { url: `${ROOT}/environment/props/waystone.svg`, width: 64, height: 80 }],
  [TEX.waystoneGlow, { url: `${ROOT}/environment/props/waystone_glow.svg`, width: 64, height: 80 }],
]);

/** Discovered-map icon art (03 §8 POIs), separate from in-world sprites. Not loaded by the scene. */
export const MAP_ICON_MANIFEST: Readonly<Record<'campfire' | 'dock' | 'poi' | 'player' | 'spawn' | 'cache' | 'waystone' | 'checkpoint', AssetEntry>> = {
  campfire: { url: `${ROOT}/ui/map_icons/campfire.svg`, width: 24, height: 24 },
  dock: { url: `${ROOT}/ui/map_icons/dock.svg`, width: 24, height: 24 },
  poi: { url: `${ROOT}/ui/map_icons/poi_ruin.svg`, width: 24, height: 24 },
  player: { url: `${ROOT}/ui/map_icons/player.svg`, width: 24, height: 24 },
  spawn: { url: `${ROOT}/ui/map_icons/spawn.svg`, width: 24, height: 24 },
  cache: { url: `${ROOT}/ui/map_icons/cache.svg`, width: 24, height: 24 },
  waystone: { url: `${ROOT}/ui/map_icons/waystone.svg`, width: 24, height: 24 },
  /** Badge, not a disc: the pin tip is at (12, 20.5) in display units and sits on the top edge of the checkpoint's own icon. */
  checkpoint: { url: `${ROOT}/ui/map_icons/checkpoint.svg`, width: 24, height: 24 },
};

/** Pin tip of the checkpoint badge in display units (24×24). */
export const CHECKPOINT_BADGE_TIP = { x: 12, y: 20.5 } as const;

/** Raster size to request from the SVG loader for a manifest entry. */
export const rasterSize = (entry: AssetEntry): { width: number; height: number } => ({ width: entry.width * TEX_SCALE, height: entry.height * TEX_SCALE });
