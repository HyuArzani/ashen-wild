import type Phaser from 'phaser';
import { WORLD_GRID } from '@ashen/game-core';
import type { ResourceNodeId } from '@ashen/game-data';
import { TERRAIN_TILES, type TerrainTile } from '@ashen/worldgen';

/**
 * Runtime-generated placeholder art. Flat shapes in the style-guide palette
 * so the prototype reads correctly before real vector assets land in M8.
 * Every texture key is listed here so scenes never hard-code strings.
 */
export const TEX = {
  terrain: 'terrain_tiles',
  player: 'player_placeholder',
  playerShadow: 'player_shadow',
  dock: 'prop_dock',
  poi: 'prop_poi',
  node: (id: ResourceNodeId): string => `node_${id}`,
} as const;

export const TILE = WORLD_GRID.tileSizeUnits;

export const TERRAIN_COLOR: Readonly<Record<TerrainTile, number>> = {
  deep_water: 0x4c6b78,
  shallow_water: 0x8299a3,
  sand: 0xd8c9a0,
  grass: 0x89916a,
  forest_floor: 0x52634a,
  rock: 0x7a746c,
};

const darken = (color: number, amount: number): number => {
  const r = Math.max(0, ((color >> 16) & 0xff) - amount);
  const g = Math.max(0, ((color >> 8) & 0xff) - amount);
  const b = Math.max(0, (color & 0xff) - amount);
  return (r << 16) | (g << 8) | b;
};

/** One row of tiles, index = TERRAIN_TILES order, with a few speckles for texture. */
export function makeTerrainTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(TEX.terrain)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  TERRAIN_TILES.forEach((tile, i) => {
    const base = TERRAIN_COLOR[tile];
    g.fillStyle(base, 1);
    g.fillRect(i * TILE, 0, TILE, TILE);
    g.fillStyle(darken(base, 14), 1);
    // deterministic speckle pattern per tile type
    for (let k = 0; k < 6; k += 1) {
      const sx = ((k * 53 + i * 17) % (TILE - 6)) + 3;
      const sy = ((k * 29 + i * 11) % (TILE - 6)) + 3;
      g.fillRect(i * TILE + sx, sy, 2, 2);
    }
    if (tile === 'shallow_water' || tile === 'deep_water') {
      g.lineStyle(1, 0xffffff, 0.12);
      g.lineBetween(i * TILE + 4, 10, i * TILE + 14, 10);
      g.lineBetween(i * TILE + 18, 22, i * TILE + 28, 22);
    }
  });
  g.generateTexture(TEX.terrain, TILE * TERRAIN_TILES.length, TILE);
  g.destroy();
}

/** Player placeholder: 32x48 body with head, seen from 3/4 overhead. */
/** Per-character placeholder tint (03 §4): Rowan ember gold, Mira mist blue. */
export const CHARACTER_ACCENT: Readonly<Record<string, number>> = { rowan: 0xd9b96c, mira: 0x8299a3 };

export const playerTextureKey = (characterId: string): string => `player_${characterId}`;

export function makePlayerTexture(scene: Phaser.Scene, accent: number, key: string = TEX.player): void {
  if (!scene.textures.exists(key)) {
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    // body
    g.fillStyle(0x80614c, 1);
    g.fillRoundedRect(8, 18, 16, 24, 6);
    g.lineStyle(2, darken(0x80614c, 40), 1);
    g.strokeRoundedRect(8, 18, 16, 24, 6);
    // accent sash
    g.fillStyle(accent, 1);
    g.fillRect(9, 28, 14, 4);
    // head
    g.fillStyle(0xe7ddc5, 1);
    g.fillCircle(16, 12, 9);
    g.lineStyle(2, 0x80614c, 1);
    g.strokeCircle(16, 12, 9);
    g.generateTexture(key, 32, 48);
    g.destroy();
  }
  if (!scene.textures.exists(TEX.playerShadow)) {
    const s = scene.make.graphics({ x: 0, y: 0 }, false);
    s.fillStyle(0x000000, 0.28);
    s.fillEllipse(14, 6, 28, 12);
    s.generateTexture(TEX.playerShadow, 28, 12);
    s.destroy();
  }
}

/** Resource node placeholders keyed by node id. Sizes follow 03 §6 (small node 96 source px → ~32 to 48 display). */
export function makeNodeTextures(scene: Phaser.Scene): void {
  const make = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void): void => {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  make(TEX.node('young_tree'), 40, 64, (g) => {
    g.fillStyle(0x80614c, 1);
    g.fillRect(17, 36, 6, 26);
    g.fillStyle(0x28372d, 1);
    g.fillEllipse(20, 26, 36, 34);
    g.fillStyle(0x52634a, 1);
    g.fillEllipse(17, 22, 26, 24);
    g.lineStyle(2, 0x1c261f, 1);
    g.strokeEllipse(20, 26, 36, 34);
  });
  make(TEX.node('fallen_branch'), 32, 16, (g) => {
    g.lineStyle(5, 0x80614c, 1);
    g.lineBetween(3, 11, 29, 5);
    g.lineStyle(3, 0x5a4334, 1);
    g.lineBetween(14, 8, 20, 2);
  });
  const rock = (key: string, color: number, fleck: number): void =>
    make(key, 36, 30, (g) => {
      g.fillStyle(color, 1);
      g.fillPoints([
        { x: 4, y: 24 },
        { x: 8, y: 8 },
        { x: 20, y: 3 },
        { x: 32, y: 12 },
        { x: 30, y: 26 },
      ], true);
      g.lineStyle(2, darken(color, 50), 1);
      g.strokePoints([
        { x: 4, y: 24 },
        { x: 8, y: 8 },
        { x: 20, y: 3 },
        { x: 32, y: 12 },
        { x: 30, y: 26 },
      ], true);
      g.fillStyle(fleck, 1);
      g.fillRect(14, 12, 4, 4);
      g.fillRect(22, 18, 3, 3);
    });
  rock(TEX.node('flint_rock'), 0x6f6a66, 0x20232b);
  rock(TEX.node('stone_rock'), 0x8c8780, 0xb6a477);
  rock(TEX.node('iron_vein'), 0x6a5a55, 0xc0714f);
  make(TEX.node('fiber_patch'), 32, 28, (g) => {
    g.lineStyle(3, 0xb6a477, 1);
    for (let i = 0; i < 5; i += 1) g.lineBetween(6 + i * 5, 26, 4 + i * 6, 6 + (i % 2) * 4);
  });
  make(TEX.node('berry_bush'), 34, 30, (g) => {
    g.fillStyle(0x52634a, 1);
    g.fillEllipse(17, 17, 32, 24);
    g.lineStyle(2, 0x28372d, 1);
    g.strokeEllipse(17, 17, 32, 24);
    g.fillStyle(0x9c3b4a, 1);
    for (const [x, y] of [[9, 14], [18, 10], [25, 18], [14, 22]] as const) g.fillCircle(x, y, 3);
  });
  make(TEX.node('herb_patch'), 30, 26, (g) => {
    g.lineStyle(3, 0x6f8a5c, 1);
    g.lineBetween(15, 24, 15, 4);
    g.lineBetween(15, 14, 6, 8);
    g.lineBetween(15, 14, 24, 8);
    g.fillStyle(0xd9b96c, 1);
    g.fillCircle(15, 4, 3);
  });
  make(TEX.dock, 48, 36, (g) => {
    g.fillStyle(0x80614c, 1);
    g.fillRect(0, 8, 48, 20);
    g.lineStyle(2, 0x5a4334, 1);
    for (let x = 6; x < 48; x += 8) g.lineBetween(x, 8, x, 28);
    g.strokeRect(0, 8, 48, 20);
  });
  make(TEX.poi, 64, 64, (g) => {
    g.fillStyle(0x453d48, 1);
    g.fillPoints([
      { x: 32, y: 4 },
      { x: 58, y: 32 },
      { x: 32, y: 60 },
      { x: 6, y: 32 },
    ], true);
    g.lineStyle(3, 0xd9b96c, 1);
    g.strokePoints([
      { x: 32, y: 4 },
      { x: 58, y: 32 },
      { x: 32, y: 60 },
      { x: 6, y: 32 },
    ], true);
  });
}

export const ENEMY_TEX: Readonly<Record<string, string>> = { bramble_boar: 'enemy_bramble_boar', gloam_mite: 'enemy_gloam_mite', hollow_sentinel: 'enemy_hollow_sentinel' };
export const STRUCTURE_TEX: Readonly<Record<string, string>> = { campfire: 'structure_campfire', workbench: 'structure_workbench', storage_box: 'structure_storage_box', raft_dock: 'structure_raft_dock' };
export const TEX_LIGHT = 'fx_light';
export const TEX_CACHE = 'prop_cache';

/** Enemy and structure placeholders: distinct silhouettes per 03 §9. */
export function makeEntityTextures(scene: Phaser.Scene): void {
  const make = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void): void => {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  make(ENEMY_TEX.bramble_boar ?? 'enemy_bramble_boar', 56, 40, (g) => {
    g.fillStyle(0x5a3f33, 1);
    g.fillEllipse(28, 22, 50, 28);
    g.lineStyle(2, 0x2e1f18, 1);
    g.strokeEllipse(28, 22, 50, 28);
    g.fillStyle(0x3e2b22, 1);
    for (let i = 0; i < 5; i += 1) g.fillTriangle(12 + i * 8, 10, 16 + i * 8, 2, 20 + i * 8, 10);
    g.fillStyle(0xe7ddc5, 1);
    g.fillTriangle(46, 24, 54, 20, 50, 30);
  });
  make(ENEMY_TEX.gloam_mite ?? 'enemy_gloam_mite', 30, 26, (g) => {
    g.fillStyle(0x2a2f3a, 1);
    g.fillEllipse(15, 14, 24, 18);
    g.lineStyle(2, 0x8299a3, 1);
    g.strokeEllipse(15, 14, 24, 18);
    g.lineStyle(2, 0x8299a3, 1);
    for (const [x1, y1, x2, y2] of [[4, 8, 0, 2], [26, 8, 30, 2], [4, 20, 0, 25], [26, 20, 30, 25]] as const) g.lineBetween(x1, y1, x2, y2);
    g.fillStyle(0xd9b96c, 1);
    g.fillCircle(11, 12, 2);
    g.fillCircle(19, 12, 2);
  });
  make(ENEMY_TEX.hollow_sentinel ?? 'enemy_hollow_sentinel', 64, 80, (g) => {
    g.fillStyle(0x5c5a5e, 1);
    g.fillRoundedRect(14, 10, 36, 56, 6);
    g.fillRect(4, 24, 14, 36);
    g.fillRect(46, 24, 14, 36);
    g.lineStyle(3, 0x2b2a2e, 1);
    g.strokeRoundedRect(14, 10, 36, 56, 6);
    g.fillStyle(0xd9b96c, 1);
    g.fillRect(24, 22, 6, 6);
    g.fillRect(34, 22, 6, 6);
  });
  make(STRUCTURE_TEX.campfire ?? 'structure_campfire', 64, 64, (g) => {
    g.fillStyle(0x7a746c, 1);
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      g.fillCircle(32 + Math.cos(a) * 22, 44 + Math.sin(a) * 11, 6);
    }
    g.fillStyle(0x80614c, 1);
    g.fillRect(20, 40, 24, 5);
    g.fillStyle(0xd9b96c, 1);
    g.fillTriangle(32, 10, 20, 42, 44, 42);
    g.fillStyle(0xf0d79a, 1);
    g.fillTriangle(32, 22, 26, 42, 38, 42);
  });
  make(STRUCTURE_TEX.workbench ?? 'structure_workbench', 64, 56, (g) => {
    g.fillStyle(0x80614c, 1);
    g.fillRect(4, 14, 56, 14);
    g.fillRect(8, 28, 8, 24);
    g.fillRect(48, 28, 8, 24);
    g.lineStyle(2, 0x5a4334, 1);
    g.strokeRect(4, 14, 56, 14);
    g.fillStyle(0x7a746c, 1);
    g.fillRect(36, 6, 14, 8);
  });
  make(STRUCTURE_TEX.storage_box ?? 'structure_storage_box', 64, 40, (g) => {
    g.fillStyle(0x80614c, 1);
    g.fillRoundedRect(4, 8, 56, 28, 4);
    g.lineStyle(2, 0x5a4334, 1);
    g.strokeRoundedRect(4, 8, 56, 28, 4);
    g.lineBetween(4, 20, 60, 20);
    g.fillStyle(0xd9b96c, 1);
    g.fillRect(29, 17, 6, 7);
  });
  make(STRUCTURE_TEX.raft_dock ?? 'structure_raft_dock', 96, 64, (g) => {
    g.fillStyle(0x80614c, 1);
    g.fillRect(0, 20, 96, 24);
    g.lineStyle(2, 0x5a4334, 1);
    for (let x = 8; x < 96; x += 10) g.lineBetween(x, 20, x, 44);
    g.fillStyle(0xb6a477, 1);
    g.fillRect(60, 8, 30, 12);
  });
  make(TEX_CACHE, 36, 30, (g) => {
    g.fillStyle(0x453d48, 1);
    g.fillRoundedRect(4, 8, 28, 20, 4);
    g.lineStyle(2, 0xd9b96c, 1);
    g.strokeRoundedRect(4, 8, 28, 20, 4);
    g.lineBetween(4, 16, 32, 16);
  });
  if (!scene.textures.exists(TEX_LIGHT)) {
    const size = 256;
    const canvas = scene.textures.createCanvas(TEX_LIGHT, size, size);
    const ctx = canvas?.getContext();
    if (canvas && ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(217,185,108,0.85)');
      grad.addColorStop(0.5, 'rgba(217,185,108,0.35)');
      grad.addColorStop(1, 'rgba(217,185,108,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      canvas.refresh();
    }
  }
}
