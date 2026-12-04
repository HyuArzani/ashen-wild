import type Phaser from 'phaser';
import { WORLD_GRID } from '@ashen/game-core';
import { TERRAIN_TILES, type TerrainTile } from '@ashen/worldgen';
import { ASSET_MANIFEST, TEX, TEX_SCALE, type AssetEntry } from './assets';
import { GROUND_SETS, isBiomeGroundTile, type GroundSet } from './biome';
import { accentOf } from './boss/bossView';

/**
 * Runtime textures that are not SVG masters: particle sprites, the shadow
 * and light gradients, the composed terrain tileset, and flat-shape
 * fallbacks for any manifest entry whose SVG failed to load. Keys come from
 * `assets.ts`; scenes never hard-code strings.
 */
export const TILE = WORLD_GRID.tileSizeUnits;

export const TERRAIN_COLOR: Readonly<Record<TerrainTile, number>> = {
  deep_water: 0x4c6b78,
  shallow_water: 0x8299a3,
  sand: 0xd8c9a0,
  grass: 0x89916a,
  forest_floor: 0x52634a,
  rock: 0x7a746c,
};

/** Flat stand-in colours for the biome ground sets, used only when a ground SVG is missing. */
const SET_TERRAIN_COLOR: Readonly<Record<Exclude<GroundSet, 'base'>, Readonly<Record<'grass' | 'forest_floor' | 'rock' | 'sand', number>>>> = {
  murk: { grass: 0x6b7050, forest_floor: 0x3f4a3a, rock: 0x5b5750, sand: 0x9a9272 },
  frost: { grass: 0xa9b8b2, forest_floor: 0x7f9490, rock: 0x8c92a0, sand: 0xcfd3cf },
  cinder: { grass: 0x4b4543, forest_floor: 0x38302f, rock: 0x5a4f4a, sand: 0x7a6a5a },
};

export function terrainFallbackColor(tile: TerrainTile, set: GroundSet): number {
  if (set !== 'base' && isBiomeGroundTile(tile)) return SET_TERRAIN_COLOR[set][tile];
  return TERRAIN_COLOR[tile];
}

/** Debris colour per resource node for gather impacts (biome nodes use the art handoff tints). */
export const NODE_DEBRIS_TINT: Readonly<Record<string, number>> = {
  young_tree: 0x80614c,
  fallen_branch: 0x80614c,
  flint_rock: 0x8a847f,
  stone_rock: 0xa39e96,
  iron_vein: 0xc0714f,
  fiber_patch: 0xb6a477,
  berry_bush: 0x9c3b4a,
  herb_patch: 0x6f8a5c,
  mushroom_cluster: 0xd2bf98,
  reed_bed: 0x7a8456,
  bog_iron_deposit: 0xb4653f,
  frost_lichen_patch: 0xb9c294,
  ice_crystal_node: 0xa9c7d2,
  ember_ore_vein: 0xd9b96c,
  obsidian_outcrop: 0x5e5870,
};

/** Tree debris per skin: ash (the default), mangrove, frost pine, charred. */
export const TREE_DEBRIS_TINT: Readonly<Record<string, number>> = { ash: 0x80614c, mangrove: 0x6e5a49, frost_pine: 0x80614c, charred: 0x4a3f3b };

export const POISON_TINT = 0x8e9c3c;
export const VENT_RING_TINT = 0xc0714f;

const darken = (color: number, amount: number): number => {
  const r = Math.max(0, ((color >> 16) & 0xff) - amount);
  const g = Math.max(0, ((color >> 8) & 0xff) - amount);
  const b = Math.max(0, (color & 0xff) - amount);
  return (r << 16) | (g << 8) | b;
};

type Draw = (g: Phaser.GameObjects.Graphics, w: number, h: number) => void;

function generate(scene: Phaser.Scene, key: string, w: number, h: number, draw: Draw): void {
  if (scene.textures.exists(key)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  draw(g, w, h);
  g.generateTexture(key, w, h);
  g.destroy();
}

/** Small white particle sprites (tinted per emitter), shadow and radial lights. */
export function makeFxTextures(scene: Phaser.Scene): void {
  generate(scene, TEX.dot, 8, 8, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillCircle(4, 4, 4);
  });
  generate(scene, TEX.chip, 6, 6, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillRect(0, 0, 6, 6);
  });
  generate(scene, TEX.leaf, 10, 6, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillEllipse(5, 3, 10, 6);
  });
  generate(scene, TEX.playerShadow, 28, 12, (g) => {
    g.fillStyle(0x20232b, 0.3);
    g.fillEllipse(14, 6, 28, 12);
  });
  radial(scene, TEX.soft, 64, '255,255,255', 1);
  radial(scene, TEX.light, 256, '217,185,108', 0.85);
}

function radial(scene: Phaser.Scene, key: string, size: number, rgb: string, peak: number): void {
  if (scene.textures.exists(key)) return;
  const canvas = scene.textures.createCanvas(key, size, size);
  const ctx = canvas?.getContext();
  if (!canvas || !ctx) return;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${rgb},${peak})`);
  grad.addColorStop(0.5, `rgba(${rgb},${peak * 0.4})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  canvas.refresh();
}

/** Extruded border around each tile in the composed tileset so filtered edges never show seams (03 §8). */
export const TILESET_EXTRUDE = 2;

/**
 * One row of tiles in TERRAIN_TILES order at TEX_SCALE× resolution, composed
 * from the loaded tile textures (or their fallbacks) so the tilemap uses one
 * texture. Each tile is extruded by TILESET_EXTRUDE px: use margin
 * TILESET_EXTRUDE and spacing 2 × TILESET_EXTRUDE when adding the tileset.
 */
export function composeTerrainTileset(scene: Phaser.Scene, set: GroundSet = 'base'): string {
  const tilesetKey = TEX.terrainSet(set);
  if (scene.textures.exists(tilesetKey)) return tilesetKey;
  const size = TILE * TEX_SCALE;
  const e = TILESET_EXTRUDE;
  const cell = size + e * 2;
  const canvas = scene.textures.createCanvas(tilesetKey, cell * TERRAIN_TILES.length, cell);
  const ctx = canvas?.getContext();
  if (!canvas || !ctx) return tilesetKey;
  TERRAIN_TILES.forEach((tile, i) => {
    // water is shared by every set; only the four ground classes have a per-set texture
    const key = TEX.tile(tile, isBiomeGroundTile(tile) ? set : 'base');
    ensureTexture(scene, key);
    // never compose Phaser's green-cross placeholder into a tileset: a key with no manifest entry is a code error
    if (!scene.textures.exists(key)) throw new Error(`no texture for tile ${tile} in set ${set} (${key})`);
    const src = scene.textures.get(key).getSourceImage() as CanvasImageSource;
    const x = i * cell + e;
    ctx.drawImage(src, x, e, size, size);
    // stretch the outermost row/column of pixels into the border
    ctx.drawImage(src, 0, 0, 1, size, x - e, e, e, size);
    ctx.drawImage(src, size - 1, 0, 1, size, x + size, e, e, size);
    ctx.drawImage(src, 0, 0, size, 1, x, 0, size, e);
    ctx.drawImage(src, 0, size - 1, size, 1, x, size + e, size, e);
  });
  canvas.refresh();
  return tilesetKey;
}

/** Generate a flat-shape stand-in for `key` if its SVG is missing. Returns true when a fallback was drawn. */
export function ensureTexture(scene: Phaser.Scene, key: string): boolean {
  if (scene.textures.exists(key)) return false;
  const entry = ASSET_MANIFEST[key];
  if (!entry) return false;
  const w = entry.width * TEX_SCALE;
  const h = entry.height * TEX_SCALE;
  generate(scene, key, w, h, fallbackDraw(key, entry));
  return true;
}

function fallbackDraw(key: string, entry: AssetEntry): Draw {
  for (const set of GROUND_SETS) {
    const tile = TERRAIN_TILES.find((t) => TEX.tile(t, set) === key);
    if (tile) return tileDraw(tile, set);
  }
  if (key === TEX.shoreFoam) {
    return (g, w) => {
      g.fillStyle(0xe7ddc5, 0.8);
      g.fillRect(0, 0, w, w * 0.08);
    };
  }
  if (key.startsWith('player_')) return bodyDraw(0x80614c, 0xe7ddc5, 0xd9b96c);
  if (key === TEX.enemy('bramble_boar')) return blobDraw(0x5a3f33, 0x2e1f18);
  if (key === TEX.enemy('gloam_mite')) return blobDraw(0x2a2f3a, 0x8299a3);
  if (key === TEX.enemy('hollow_sentinel')) return boxDraw(0x5c5a5e, 0x2b2a2e);
  if (key === TEX.node('young_tree') || key === TEX.nodeDepleted('young_tree') || key.startsWith('tree_')) return treeDraw(key.endsWith('_depleted'));
  if (key === TEX.poisonPool) return poolDraw();
  if (key === TEX.ventDormant || key === TEX.ventBurst) return ventDraw(key === TEX.ventBurst);
  // M14: a flat block in the boss's accent colour stands in for a missing costume; zone art falls back to a tinted patch
  if (key.startsWith('boss_')) return bossBlockDraw(accentOf(key.slice(5, key.lastIndexOf('_'))));
  if (key === TEX.enemy('charred_boar')) return blobDraw(0x3a2a26, 0xc0714f);
  if (key === TEX.finalGateOpen) return boxDraw(0x2b2a2e, 0x89916a);
  if (key === TEX.zonePool) return poolDraw();
  if (key === TEX.zoneVent || key === TEX.zoneVentBurst) return ventDraw(key === TEX.zoneVentBurst);
  if (key.startsWith('fx_bz_')) return blobDraw(0x453d48, 0x7a746c);
  if (key === TEX.bossLair) return boxDraw(0x453d48, 0xc0714f);
  if (key === TEX.finalGate) return boxDraw(0x2b2a2e, 0xd9b96c);
  if (key.startsWith('node_')) return blobDraw(key.endsWith('_depleted') ? 0x7a746c : 0x52634a, 0x28372d);
  if (key === TEX.campfireFlame) return blobDraw(0xd9b96c, 0xa8782e);
  if (key.startsWith('structure_') || key === TEX.dock) return boxDraw(0x80614c, 0x5a4334);
  if (key === TEX.poi) return boxDraw(0x453d48, 0xd9b96c);
  if (key === TEX.cache) return boxDraw(0x453d48, 0xd9b96c);
  if (key === TEX.waystone) return boxDraw(0x6b6f73, 0x2b2f33);
  if (key === TEX.waystoneGlow) return blobDraw(0xfbe9b4, 0xd9b96c);
  void entry;
  return boxDraw(0x7a746c, 0x4e4a44);
}

function bossBlockDraw(accent: number): Draw {
  return (g, w, h) => {
    g.fillStyle(0x453d48, 1);
    g.fillRoundedRect(w * 0.1, h * 0.1, w * 0.8, h * 0.85, TEX_SCALE * 8);
    g.lineStyle(TEX_SCALE * 3, accent, 1);
    g.strokeRoundedRect(w * 0.1, h * 0.1, w * 0.8, h * 0.85, TEX_SCALE * 8);
  };
}

function tileDraw(tile: TerrainTile, set: GroundSet): Draw {
  return (g, w, h) => {
    const base = terrainFallbackColor(tile, set);
    g.fillStyle(base, 1);
    g.fillRect(0, 0, w, h);
    g.fillStyle(darken(base, 14), 1);
    for (let k = 0; k < 6; k += 1) g.fillRect(((k * 53) % (w - 8)) + 4, ((k * 29) % (h - 8)) + 4, 4, 4);
  };
}

function bodyDraw(body: number, head: number, accent: number): Draw {
  return (g, w, h) => {
    g.fillStyle(body, 1);
    g.fillRoundedRect(w * 0.25, h * 0.36, w * 0.5, h * 0.55, w * 0.15);
    g.fillStyle(accent, 1);
    g.fillRect(w * 0.28, h * 0.58, w * 0.44, h * 0.08);
    g.fillStyle(head, 1);
    g.fillCircle(w * 0.5, h * 0.24, w * 0.26);
    g.lineStyle(TEX_SCALE * 2, darken(body, 40), 1);
    g.strokeCircle(w * 0.5, h * 0.24, w * 0.26);
  };
}

function blobDraw(fill: number, line: number): Draw {
  return (g, w, h) => {
    g.fillStyle(fill, 1);
    g.fillEllipse(w / 2, h * 0.55, w * 0.9, h * 0.8);
    g.lineStyle(TEX_SCALE * 2, line, 1);
    g.strokeEllipse(w / 2, h * 0.55, w * 0.9, h * 0.8);
  };
}

function boxDraw(fill: number, line: number): Draw {
  return (g, w, h) => {
    g.fillStyle(fill, 1);
    g.fillRoundedRect(w * 0.06, h * 0.15, w * 0.88, h * 0.8, TEX_SCALE * 4);
    g.lineStyle(TEX_SCALE * 2, line, 1);
    g.strokeRoundedRect(w * 0.06, h * 0.15, w * 0.88, h * 0.8, TEX_SCALE * 4);
  };
}

function treeDraw(depleted: boolean): Draw {
  return (g, w, h) => {
    g.fillStyle(0x80614c, 1);
    g.fillRect(w * 0.42, h * (depleted ? 0.72 : 0.56), w * 0.16, h * (depleted ? 0.22 : 0.4));
    if (depleted) return;
    g.fillStyle(0x28372d, 1);
    g.fillEllipse(w / 2, h * 0.4, w * 0.9, h * 0.56);
    g.fillStyle(0x52634a, 1);
    g.fillEllipse(w * 0.44, h * 0.34, w * 0.62, h * 0.4);
  };
}

function poolDraw(): Draw {
  return (g, w, h) => {
    g.fillStyle(POISON_TINT, 0.55);
    g.fillEllipse(w / 2, h / 2, w * 0.9, h * 0.9);
    g.lineStyle(TEX_SCALE * 2, 0x5a6424, 1);
    g.strokeEllipse(w / 2, h / 2, w * 0.9, h * 0.9);
  };
}

function ventDraw(burst: boolean): Draw {
  return (g, w, h) => {
    g.fillStyle(0x2b2a2e, 1);
    g.fillEllipse(w / 2, h * 0.828, w * 0.8, h * 0.14);
    if (!burst) return;
    g.fillStyle(0xd9b96c, 0.9);
    g.fillRect(w * 0.3, h * 0.2, w * 0.4, h * 0.62);
  };
}
