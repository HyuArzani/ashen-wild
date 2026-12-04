import Phaser from 'phaser';
import {
  ATTACK_ARC_RADIANS,
  ATTACK_RANGE_UNITS,
  BALANCE,
  CHECKPOINT_ACTIVATION_RANGE_UNITS,
  PLACEMENT_RANGE_UNITS,
  SATCHEL_UNPACK_RANGE_UNITS,
  STRUCTURE_INTERACT_RANGE,
  WORLD_GRID,
  ambientLight,
  clockSeconds,
  checkHarvest,
  dockInReach,
  skillModifiers,
  facingVector,
  footprintCenter,
  footprintTiles,
  formatClock,
  lightAt,
  occupancyLookup,
  phaseOf,
  secondsUntilNight,
  tileCenter,
  validatePlacement,
  ventPhaseAt,
  worldToTile,
  type Facing,
  type MapDiscovery,
  type Rotation,
  type SimEnemy,
  type SimEvent,
  type SimPlayer,
  type SimRejectReason,
  type StructureState,
  type TileCoord,
  type Vec2,
} from '@ashen/game-core';
import { BOSS_BY_ID, BOSS_RULES, CHARACTER_BY_ID, ENEMY_BY_ID, HAZARD_BY_ID, ISLAND_TEMPLATE_BY_ID, ITEM_BY_ID, MILESTONE_BY_ID, POI_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, SKILL_NODE_BY_ID, STRUCTURE_BY_ID, type BossId, type CharacterId, type HazardId, type IslandBiome, type IslandTemplateId, type ItemId, type RecipeId, type ResourceNodeId, type SkillNodeId, type StructureId } from '@ashen/game-data';
import { catalogueContent as content } from '@ashen/protocol';
import { TERRAIN_TILES, cellKey, createMapDiscovery, isCellDiscovered, revealAround, type GeneratedIsland } from '@ashen/worldgen';
import type { CampfireOffer } from './checkpoint';
import type { ActionName, GameRuntime, InteractPrompt, MapHazardMarker, PartyMember, PlacingView, PlayerAnim, RecipeView, SkillView } from './runtime';
import type { GameSession } from './session';
import { toPhaserKeyCode, type BindingAction } from '../lib/keybindings';
import { ASSET_MANIFEST, TEX, TEX_SCALE, rasterSize } from './assets';
import { artContextFor, assetNeeded, biomeOfTemplate, groundSetFor, treeSkinFor, ventTiming, type GroundSet, type IslandArtContext, type TreeSkin } from './biome';
import { missingToolText } from './harvestHint';
import { poolDecalSize, ventVisual, placedHazards } from './hazardView';
import { afflictionToast, loadSeenHints, saveSeenHints, statusChips, statusToast, takeHazardHint } from './status';
import { BossRenderer } from './boss/BossRenderer';
import { announceText, barsSignature, bossBars, bossMusicActive, defeatText, departText, type BossBarModel } from './boss/bossView';
import { GATE_REJECT_TEXT, deliveredText, gatePrompt, relicToDeliver } from './boss/gate';
import { mapBossInfo } from './boss/mapInfo';
import { bakeShape, dashedCircle } from './boss/bake';
import { EMPTY_BOSS_FRAME, bossFrame, type BossFrame } from './boss/fixture';
import { templateNameFor, travelOptions } from './travel';
import { NODE_DEBRIS_TINT, POISON_TINT, TILE, TILESET_EXTRUDE, TREE_DEBRIS_TINT, VENT_RING_TINT, composeTerrainTileset, ensureTexture, makeFxTextures } from './textures';
import { ANIM_HOLD_MS, createPose, enemyMotion, enemyPose, inView, playerPose, remoteAnim, shoreFoamRotation, type Pose } from './sprites';
import { inUnpackRange } from './satchel';
import { CHECKPOINT_REJECT_TEXT, checkpointToast, WAYSTONE_POI_ID, checkpointOnMap, campfireOffer, glowAlpha, glowingWaystoneId, respawnDescription, waystonePromptText } from './checkpoint';
import { FX_DEPTH, FxManager, detectPowerHints, effectBudget, type EffectBudget } from './fx';

export interface IslandSceneData {
  runtime: GameRuntime;
  session: GameSession;
}

/** ASSUMPTION: reveal and vision radius in tiles; tune with camera zoom. */
const VISION_TILES = 10;
const HUD_INTERVAL_MS = 100;
/** The server's checkpoint reach (waystone interact tile and campfire centre alike); the prompt never shows beyond it. */
const WAYSTONE_RANGE = CHECKPOINT_ACTIVATION_RANGE_UNITS;
const MAX_DT = 0.05;
/** ASSUMPTION: autosave shortly after a change and at least every 30 s. */
const AUTOSAVE_DEBOUNCE_MS = 4000;
const AUTOSAVE_INTERVAL_MS = 30000;

const REJECT_TEXT: Record<SimRejectReason, string> = {
  DUPLICATE_COMMAND: 'Already done',
  NOT_ALIVE: 'You are down',
  OUT_OF_RANGE: 'Too far away',
  COOLDOWN: 'Not ready yet',
  INSUFFICIENT_STAMINA: 'Not enough stamina',
  INVALID_TARGET: 'Nothing to do there',
  MISSING_TOOL: 'Missing tool',
  NODE_DEPLETED: 'Nothing left to gather',
  INVENTORY_FULL: 'Inventory full',
  INSUFFICIENT_INGREDIENTS: 'Missing ingredients',
  RECIPE_LOCKED: 'Recipe locked',
  WRONG_STATION: 'Needs a crafting station',
  INVALID_PLACEMENT: 'Cannot build there',
  NOT_EDIBLE: 'Cannot eat that',
  INVALID_DESTINATION: 'Cannot sail there',
  DESTINATION_LOCKED: 'That island is not charted yet',
  INSUFFICIENT_SKILL_POINTS: 'Not enough skill points',
  ...CHECKPOINT_REJECT_TEXT,
  ...GATE_REJECT_TEXT,
  BUSY: 'Busy',
};

const rejectText = (reason: string): string => (reason in REJECT_TEXT ? REJECT_TEXT[reason as SimRejectReason] : reason);

interface NodeView {
  id: string;
  nodeId: ResourceNodeId;
  tile: TileCoord;
  name: string;
  sprite: Phaser.GameObjects.Image;
  /** World position of the foot anchor, cached for culling and effects. */
  x: number;
  y: number;
  depleted: boolean;
  /** Desynchronises the leaf sway between trees. */
  seed: number;
  wobbleUntil: number;
}

interface EnemyView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  bar: Phaser.GameObjects.Graphics;
  /** Lives outside the container so it can sit above the night fog (03 §11). */
  telegraph: Phaser.GameObjects.Graphics;
  hitUntil: number;
  seed: number;
  lastAi: string;
  /** Hit-reaction knockback offset, decays each frame. */
  kickX: number;
  kickY: number;
}

interface StructureView {
  sprite: Phaser.GameObjects.Image;
  light: Phaser.GameObjects.Image | null;
  flame: Phaser.GameObjects.Image | null;
  x: number;
  y: number;
}

/** A placed hazard disc as drawn: pool decal or vent sprite, plus its danger radius in world units. */
interface HazardView {
  id: string;
  hazardId: HazardId;
  x: number;
  y: number;
  radius: number;
  sprite: Phaser.GameObjects.Image;
  /** Pools only: the dashed rim, one Graphics per pool so it can be culled (a shared one is replayed every frame). */
  rim?: Phaser.GameObjects.Graphics;
  /** Vents only: last phase seen, to trigger the burst puff once. */
  phase: 'dormant' | 'telegraph' | 'burst';
}

interface Target {
  id: string;
  kind: 'node' | 'structure' | 'cache' | 'waystone' | 'poi';
  name: string;
  position: Vec2;
}

interface WaystoneView {
  id: string;
  sprite: Phaser.GameObjects.Image;
  /** Overlay drawn only while this is the viewer's own checkpoint. */
  glow: Phaser.GameObjects.Image;
  pool: Phaser.GameObjects.Image;
  /** Interact tile centre: where the player stands and where range is measured. */
  stand: Vec2;
  glowing: boolean;
  glowSince: number;
}

interface PlayerView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  /** Transient anim triggered by an event for this remote player. */
  anim: PlayerAnim | null;
  animUntil: number;
  lastX: number;
  lastY: number;
}

interface Placing {
  structureId: StructureId;
  rotation: Rotation;
}

const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/** Sprites are rasterised at TEX_SCALE× and drawn at this scale. */
const INV = 1 / TEX_SCALE;
/** Foot anchor of a character sprite inside its container. */
const FOOT_Y = 16;
const ENEMY_FOOT_Y = 10;
/** Depth bands: night fog sits above the world, telegraphs above the fog, lights above both. */
const NIGHT_DEPTH = 50000;
const TELEGRAPH_DEPTH = 60000;
const LIGHT_DEPTH = 99999;
/** Culling cadence and margin (04 §9). */
const CULL_EVERY_FRAMES = 6;
const CULL_MARGIN = 96;
/** Ambient effect cadences in ms. */
const SHIMMER_MS = 280;
const MOTE_MS = 420;
const FOG_MS = 260;
const LEAF_MS = 520;
const EMBER_MS = 140;
const GATHER_HIT_MS = 300;
const WATER_TILE_INDICES = [TERRAIN_TILES.indexOf('shallow_water'), TERRAIN_TILES.indexOf('deep_water')];
const LAND_TILE_INDICES = new Set([TERRAIN_TILES.indexOf('sand'), TERRAIN_TILES.indexOf('grass'), TERRAIN_TILES.indexOf('forest_floor'), TERRAIN_TILES.indexOf('rock')]);

/**
 * Renders one island and drives a local, single-player simulation built from
 * the same pure rules the server will run (M6). Nothing here decides
 * gameplay outcomes: every intent becomes a command, every change an event.
 */
export class IslandScene extends Phaser.Scene {
  private runtime!: GameRuntime;
  private boundJson = '';
  private session!: GameSession;
  private islandId = '';
  private island!: GeneratedIsland;
  private player!: Phaser.GameObjects.Container;
  private playerSprite!: Phaser.GameObjects.Image;
  private facingArrow!: Phaser.GameObjects.Triangle;
  private swing!: Phaser.GameObjects.Graphics;
  private anim: PlayerAnim = 'idle';
  private animUntil = 0;
  private discovery!: MapDiscovery;
  private visible = new Set<string>();
  private fog!: Phaser.GameObjects.Graphics;
  private fogDirty = true;
  private lastCell = '';
  private hudAt = 0;
  private seenPresses: Record<ActionName, number> = { attack: 0, dodge: 0, interact: 0, ability: 0, map: 0, inventory: 0, craft: 0 };
  private nodes: NodeView[] = [];
  private nodeById = new Map<string, NodeView>();
  private enemyViews = new Map<string, EnemyView>();
  private structureViews = new Map<string, StructureView>();
  private cacheViews = new Map<string, Phaser.GameObjects.Image>();
  private waystones: WaystoneView[] = [];
  private checkpointKey = '';
  private biome: IslandBiome = 'temperate';
  private groundSet: GroundSet = 'base';
  private treeSkin: TreeSkin = 'ash';
  private hazardViews: HazardView[] = [];
  private ventGraphics!: Phaser.GameObjects.Graphics;
  private ventSignature = '';
  /** Hazards already explained to this player in this browser (one toast each). */
  private seenHints: Set<string> = loadSeenHints(typeof localStorage === 'undefined' ? undefined : localStorage);
  private wasChilled = false;
  private playerViews = new Map<string, PlayerView>();
  private target: Target | null = null;
  private highlight!: Phaser.GameObjects.Graphics;
  private ghost!: Phaser.GameObjects.Graphics;
  private placing: Placing | null = null;
  private placingView: PlacingView | null = null;
  private openStorageId: string | null = null;
  private activeHotbar = 0;
  private lastLifeState = 'alive';
  private dirtyAt: number | null = null;
  private lastSaveAt = 0;
  private keys!: Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;
  private fx!: FxManager;
  private bosses!: BossRenderer;
  private bossState: BossFrame = EMPTY_BOSS_FRAME;
  /** The map's boss info is republished when the world view object changes or a boss/relic/gate event arrives (M14-02). */
  private mapBossWorld: BossFrame['bossWorld'] | undefined;
  private mapBossStale = false;
  private barsSig = '';
  private barsCache: BossBarModel[] = [];
  private budget!: EffectBudget;
  private reduced = false;
  private night!: Phaser.GameObjects.Rectangle;
  /** Static props (docks, POIs, labels) that only need culling. */
  private props: (Phaser.GameObjects.Image | Phaser.GameObjects.Text)[] = [];
  private trees: NodeView[] = [];
  private visibleTrees: NodeView[] = [];
  private frame = 0;
  private shimmerAt = 0;
  private moteAt = 0;
  private fogAt = 0;
  private leafAt = 0;
  private emberAt = 0;
  private gatherHitAt = 0;
  private readonly pose: Pose = createPose();
  private swingProgress = { t: 0 };

  constructor() {
    super('island');
  }

  init(data: IslandSceneData): void {
    this.runtime = data.runtime;
    this.session = data.session;
    this.islandId = this.session.islandId;
    this.island = this.session.generated;
    // a restart (island travel) must not keep views from the previous island
    this.nodes = [];
    this.nodeById = new Map();
    this.enemyViews = new Map();
    this.structureViews = new Map();
    this.cacheViews = new Map();
    this.waystones = [];
    this.checkpointKey = '';
    this.hazardViews = [];
    this.ventSignature = '';
    this.wasChilled = false;
    const templateId = this.island.metadata.templateId;
    this.biome = biomeOfTemplate(templateId);
    this.groundSet = groundSetFor(this.biome);
    this.treeSkin = treeSkinFor(this.biome);
    this.playerViews = new Map();
    this.target = null;
    this.placing = null;
    this.placingView = null;
    this.openStorageId = null;
    this.anim = 'idle';
    this.lastCell = '';
    this.visible = new Set();
    this.props = [];
    this.trees = [];
    this.visibleTrees = [];
    this.frame = 0;
  }

  /** Vector masters from the manifest; anything that fails to load gets a flat-shape fallback in create(). */
  preload(): void {
    // only this island's biome set, tree skin, nodes, hazards and POIs load; travel to another biome loads its set then
    const ctx = this.artContext();
    for (const [key, entry] of Object.entries(ASSET_MANIFEST)) {
      if (assetNeeded(entry.scope, ctx) && !this.textures.exists(key)) this.load.svg(key, entry.url, rasterSize(entry));
    }
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      // keep going; ensureTexture() draws a stand-in for the missing key
      void file;
    });
  }

  create(): void {
    makeFxTextures(this);
    const ctx = this.artContext();
    const fallbacks: string[] = [];
    for (const [key, entry] of Object.entries(ASSET_MANIFEST)) if (assetNeeded(entry.scope, ctx) && ensureTexture(this, key)) fallbacks.push(key);
    const tilesetKey = composeTerrainTileset(this, this.groundSet);
    // DOM hooks for the browser smoke: which art set is up and which textures fell back to flat shapes
    this.game.canvas.dataset.biome = this.biome;
    this.game.canvas.dataset.groundSet = this.groundSet;
    this.game.canvas.dataset.fallbackTextures = fallbacks.join(',');
    this.game.canvas.dataset.hazards = String(placedHazards(this.island.metadata.hazards).length);
    this.reduced = this.runtime.settings.get().reducedMotion;
    this.budget = effectBudget(detectPowerHints(), this.reduced);
    this.fx = new FxManager(this, this.budget);
    this.bosses = new BossRenderer({
      scene: this,
      fx: this.fx,
      session: this.session,
      state: () => this.bossState,
      reduced: () => this.reduced,
      noFlash: () => this.reduced || this.runtime.settings.get().reducedFlash,
      floatText: (at, text, color) => this.floatText(at, text, color),
    });
    this.barsSig = '';
    this.barsCache = [];

    const { terrain, metadata } = this.island;
    const rows: number[][] = [];
    for (let y = 0; y < terrain.heightTiles; y += 1) {
      rows.push(Array.from(terrain.tiles.subarray(y * terrain.widthTiles, (y + 1) * terrain.widthTiles)));
    }
    const px = TILE * TEX_SCALE;
    const map = this.make.tilemap({ data: rows, tileWidth: px, tileHeight: px });
    const tileset = map.addTilesetImage(tilesetKey, tilesetKey, px, px, TILESET_EXTRUDE, TILESET_EXTRUDE * 2);
    if (!tileset) throw new Error('terrain tileset missing');
    map.createLayer(0, tileset, 0, 0)?.setScale(INV).setDepth(0);
    this.placeShoreline(map);

    this.placeProps();
    this.placeHazards();
    this.highlight = this.add.graphics().setDepth(1);
    this.ghost = this.add.graphics().setDepth(2);

    const pos = this.session.player.position;
    const shadow = this.add.image(0, FOOT_Y - 2, TEX.playerShadow);
    this.playerSprite = this.add.image(0, FOOT_Y, TEX.player(this.session.player.characterId)).setOrigin(0.5, 1).setScale(INV);
    this.facingArrow = this.add.triangle(0, 22, 0, 0, 10, 5, 0, 10, 0xd9b96c, 0.9).setOrigin(0.5, 0.5);
    this.swing = this.add.graphics();
    this.player = this.add.container(pos.x, pos.y, [shadow, this.facingArrow, this.playerSprite, this.swing]);
    this.player.setDepth(pos.y);
    // the map snapshot reads discovery, so it must exist before any structure view publishes it
    this.discovery = this.session.getDiscovery?.(metadata.islandId) ?? createMapDiscovery(metadata.islandId, { widthTiles: terrain.widthTiles, heightTiles: terrain.heightTiles });
    for (const s of Object.values(this.session.island.structures)) this.addStructureView(s);
    for (const c of Object.values(this.session.island.deathCaches)) this.addCacheView(c.id, c.position);

    // night fog: a cool wash fixed to the camera view, below telegraphs and lights (03 §11)
    this.night = this.add.rectangle(0, 0, 10, 10, 0x2a2740, 0).setDepth(NIGHT_DEPTH);
    this.fog = this.add.graphics().setDepth(100000);
    this.reveal();

    const cam = this.cameras.main;
    cam.setBounds(0, 0, terrain.widthTiles * TILE, terrain.heightTiles * TILE);
    cam.startFollow(this.player, true, 0.12, 0.12);
    this.applyZoom();
    this.scale.on('resize', this.applyZoom, this);

    this.setupKeyboard();
    const unsubscribeKeys = this.runtime.settings.subscribe(() => this.syncKeyBindings());
    this.runtime.hud.set((h) => ({ ...h, ready: true, islandName: ISLAND_TEMPLATE_BY_ID[metadata.templateId].name, biome: this.biome, statuses: [], seed: this.session.seed, islandId: this.islandId, characterId: this.session.player.characterId }));
    const onHide = (): void => void this.session.save();
    window.addEventListener('pagehide', onHide);
    this.events.once('shutdown', () => {
      unsubscribeKeys();
      this.scale.off('resize', this.applyZoom, this);
      window.removeEventListener('pagehide', onHide);
      this.bosses.destroy();
      this.fx.destroy();
      void this.session.save();
    });
    this.lastSaveAt = this.time.now;
    this.dirtyAt = null;
  }

  /** Foam decals on shallow water that touches land so the shoreline reads at any zoom (03 §8). */
  private placeShoreline(map: Phaser.Tilemaps.Tilemap): void {
    const { terrain } = this.island;
    const w = terrain.widthTiles;
    const h = terrain.heightTiles;
    const shallow = TERRAIN_TILES.indexOf('shallow_water');
    const land = (tx: number, ty: number): boolean => tx >= 0 && ty >= 0 && tx < w && ty < h && LAND_TILE_INDICES.has(terrain.tiles[ty * w + tx] ?? -1);
    const px = TILE * TEX_SCALE;
    const foamSet = map.addTilesetImage(TEX.shoreFoam, TEX.shoreFoam, px, px, 0, 0, 1000);
    if (!foamSet) return;
    const layer = map.createBlankLayer('shore', foamSet, 0, 0, w, h, px, px);
    if (!layer) return;
    layer.setScale(INV).setDepth(0.5);
    for (let ty = 0; ty < h; ty += 1) {
      for (let tx = 0; tx < w; tx += 1) {
        if (terrain.tiles[ty * w + tx] !== shallow) continue;
        const rot = shoreFoamRotation(land(tx, ty - 1), land(tx + 1, ty), land(tx, ty + 1), land(tx - 1, ty));
        if (rot === null) continue;
        const tile = layer.putTileAt(1000, tx, ty);
        if (tile) tile.rotation = rot;
      }
    }
  }

  private placeProps(): void {
    const { metadata, resources } = this.island;
    for (const r of resources) {
      const def = RESOURCE_NODE_BY_ID[r.nodeId];
      const c = tileCenter(r.tile.tx, r.tile.ty);
      const y = c.y + TILE * 0.4;
      const sprite = this.add.image(c.x, y, this.nodeTexture(r.nodeId, false)).setOrigin(0.5, 1).setScale(INV).setDepth(y);
      const view: NodeView = { id: r.id, nodeId: r.nodeId, tile: r.tile, name: def.name, sprite, x: c.x, y, depleted: false, seed: (r.tile.tx * 31 + r.tile.ty * 17) % 97, wobbleUntil: 0 };
      this.nodes.push(view);
      this.nodeById.set(r.id, view);
      if (r.nodeId === 'young_tree') this.trees.push(view);
      this.refreshNodeVisual(r.id);
    }
    for (const d of metadata.dockTiles) {
      const c = tileCenter(d.tx, d.ty);
      this.props.push(this.add.image(c.x, c.y, TEX.dock).setScale(INV).setDepth(c.y - TILE));
    }
    for (const p of metadata.pois) {
      const c = tileCenter(p.interactTile.tx, p.interactTile.ty);
      if (p.poiId === WAYSTONE_POI_ID) this.addWaystone(p.id, p.origin, c);
      else if (p.poiId === 'boss_lair' || p.poiId === 'final_gate') this.addInertLandmark(p.poiId, p.origin);
      else this.props.push(this.add.image(c.x, c.y + TILE * 0.5, TEX.poi).setOrigin(0.5, 1).setScale(INV).setDepth(c.y));
      this.props.push(
        this.add
          .text(c.x, c.y + 6, POI_BY_ID[p.poiId].name, { fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#e7ddc5', stroke: '#20232b', strokeThickness: 3 })
          .setOrigin(0.5, 0)
          .setDepth(c.y + 1),
      );
    }
  }

  /**
   * Boss lair marker with a subtle arena boundary, and the final gate monolith (M13). Both are inert until M14: they
   * draw and can be examined, nothing more. The sprite stands on the footprint centre; art foot anchors come from the handoff
   * (lair y=240 of 256, gate y=500 of 512).
   */
  private addInertLandmark(poiId: 'boss_lair' | 'final_gate', origin: TileCoord): void {
    const def = POI_BY_ID[poiId];
    const fp = def.footprintTiles;
    const cx = (origin.tx + fp.width / 2) * TILE;
    const cy = (origin.ty + fp.height / 2) * TILE;
    if (poiId === 'boss_lair') {
      // ground layer (above decals, below every sprite) so a guardian standing on its lair is never drawn through the arch (M14-06)
      const sprite = this.add.image(cx, cy + 4, TEX.bossLair).setOrigin(0.5, 240 / 256).setScale(INV).setDepth(0.8);
      this.props.push(sprite);
      if (def.reward.kind === 'boss_arena') {
        // baked once: a Graphics this size would be re-tessellated every frame
        const r = def.reward.arenaRadiusTiles * TILE;
        bakeShape(this, cx, cy, 0, { x0: -r, y0: -r, x1: r, y1: r }, 0.7, (g) => {
          g.lineStyle(2, 0xe7ddc5, 0.3);
          dashedCircle(g, r, 120);
        });
      }
      return;
    }
    // the gate's 4 drawn sockets say nothing about a relic count; it is just a sealed monolith
    const baseY = (origin.ty + fp.height) * TILE - 6;
    this.props.push(this.bosses.addGate(cx, baseY));
  }

  private strokeDashedCircle(g: Phaser.GameObjects.Graphics, x: number, y: number, radius: number, colour: number, alpha: number, width: number, segments: number): void {
    g.lineStyle(width, colour, alpha);
    const step = (Math.PI * 2) / segments;
    for (let i = 0; i < segments; i += 2) {
      g.beginPath();
      g.arc(x, y, radius, i * step, (i + 1) * step, false);
      g.strokePath();
    }
  }

  /** Placed hazards from island metadata (read `?? []`): poison pool decals and heat vents. Ambient cold is not placed. */
  private placeHazards(): void {
    this.ventGraphics = this.add.graphics().setDepth(TELEGRAPH_DEPTH);
    for (const h of placedHazards(this.island.metadata.hazards)) {
      const c = tileCenter(h.tile.tx, h.tile.ty);
      const radius = h.radiusTiles * TILE;
      if (h.hazardId === 'poison_pool') {
        const size = poolDecalSize(h.radiusTiles, TILE);
        const sprite = this.add.image(c.x, c.y, TEX.poisonPool).setDisplaySize(size, size).setDepth(0.6);
        // the edge reads without colour: a dashed rim on top of the decal
        const rim = this.add.graphics().setDepth(0.7);
        this.strokeDashedCircle(rim, c.x, c.y, radius, POISON_TINT, 0.85, 2, Math.max(16, h.radiusTiles * 12));
        this.hazardViews.push({ id: h.id, hazardId: h.hazardId, x: c.x, y: c.y, radius: radius * 1.12, sprite, rim, phase: 'dormant' });
      } else if (h.hazardId === 'heat_vent') {
        // vent centre sits at (0.5, 0.828) of its 32×64 art
        const sprite = this.add.image(c.x, c.y, TEX.ventDormant).setOrigin(0.5, 212 / 256).setScale(INV).setDepth(c.y);
        this.hazardViews.push({ id: h.id, hazardId: h.hazardId, x: c.x, y: c.y, radius, sprite, phase: 'dormant' });
      }
    }
  }

  /** Vents follow the island clock (game-core `ventPhaseAt`): faint ring while dormant, filling warning ring during the telegraph, burst sprite on the beat. */
  private renderHazards(time: number): void {
    const g = this.ventGraphics;
    g.clear();
    const timing = ventTiming();
    const view = this.cameras.main.worldView;
    const now = this.session.island.worldSeconds;
    let signature = '';
    for (const h of this.hazardViews) {
      const on = inView(view, h.x, h.y, h.radius + CULL_MARGIN);
      h.sprite.setVisible(on);
      h.rim?.setVisible(on);
      if (h.hazardId === 'poison_pool') {
        if (on && !this.reduced) h.sprite.setAlpha(0.88 + 0.08 * Math.sin(time / 700 + h.x));
        continue;
      }
      if (h.hazardId !== 'heat_vent' || !timing) continue;
      const state = ventPhaseAt(now, h.id, timing);
      signature += state.phase === 'dormant' ? 'd' : state.phase === 'telegraph' ? 't' : 'b';
      if (state.phase === 'burst' && h.phase !== 'burst' && on && !this.reduced) {
        for (let i = 0; i < 3; i += 1) this.fx.ember(h.x + (Math.random() - 0.5) * 14, h.y - 12 - Math.random() * 14);
        this.fx.dustPuff(h.x, h.y, 3);
      }
      h.phase = state.phase;
      if (!on) continue;
      const look = ventVisual(state, timing, this.reduced);
      h.sprite.setTexture(look.sprite === 'burst' ? TEX.ventBurst : TEX.ventDormant).setOrigin(0.5, 212 / 256);
      if (look.outline === 'solid') {
        g.lineStyle(3, VENT_RING_TINT, look.outlineAlpha);
        g.strokeCircle(h.x, h.y, h.radius);
      } else {
        this.strokeDashedCircle(g, h.x, h.y, h.radius, VENT_RING_TINT, look.outlineAlpha, 2, 28);
      }
      if (look.fill > 0) {
        g.fillStyle(look.sprite === 'burst' ? 0xd9b96c : VENT_RING_TINT, look.fillAlpha);
        g.fillCircle(h.x, h.y, Math.max(2, h.radius * look.fill));
      }
    }
    if (signature !== this.ventSignature) {
      this.ventSignature = signature;
      this.game.canvas.dataset.ventPhases = signature;
    }
  }

  private artContext(): IslandArtContext {
    return artContextFor(this.island);
  }

  /** Tree art follows the island's skin; every other node has one texture pair. */
  private nodeTexture(nodeId: ResourceNodeId, depleted: boolean): string {
    if (nodeId === 'young_tree') return TEX.tree(this.treeSkin, depleted);
    return depleted ? TEX.nodeDepleted(nodeId) : TEX.node(nodeId);
  }

  /** Waystone: dormant sprite always, glow overlay and light pool only on the viewer's active stone (art handoff M11). */
  private addWaystone(id: string, origin: TileCoord, stand: Vec2): void {
    // 2×2 footprint centre; the sprite's bottom edge sits 16 units below it and the stone is depth-sorted by the footprint's bottom edge
    const cx = (origin.tx + 1) * TILE;
    const cy = (origin.ty + 1) * TILE;
    const depth = (origin.ty + 2) * TILE;
    const sprite = this.add.image(cx, cy + 16, TEX.waystone).setOrigin(0.5, 1).setScale(INV).setDepth(depth);
    const glow = this.add.image(cx, cy + 16, TEX.waystoneGlow).setOrigin(0.5, 1).setScale(INV).setDepth(NIGHT_DEPTH + 1).setVisible(false);
    const pool = this.add.image(cx, cy + 8, TEX.soft).setTint(0xd9b96c).setAlpha(0.15).setDisplaySize(TILE * 3, TILE * 1.5).setBlendMode(Phaser.BlendModes.ADD).setDepth(NIGHT_DEPTH + 0.5).setVisible(false);
    this.props.push(sprite);
    this.waystones.push({ id, sprite, glow, pool, stand, glowing: false, glowSince: 0 });
  }

  /** Glow follows `self.checkpoint` every frame so it switches the moment the server changes it; steady under reduced motion. */
  private updateWaystones(time: number): void {
    // the map marker follows the checkpoint too, not just discovery and structure changes
    const cp = this.session.player.checkpoint;
    const key = cp ? `${cp.islandId}|${cp.kind}|${cp.entityId ?? ''}` : '';
    if (key !== this.checkpointKey) {
      this.checkpointKey = key;
      this.publishMap();
    } else if (this.mapBossStale || this.mapBossWorld !== this.bossState.bossWorld) {
      this.publishMap();
    }
    if (this.waystones.length === 0) return;
    const active = glowingWaystoneId(this.session.player.checkpoint);
    // DOM hook for the browser smoke: which stone should glow and how many glow sprites are actually shown
    const canvas = this.game.canvas;
    canvas.dataset.waystoneGlow = active ?? '';
    canvas.dataset.waystoneGlowShown = String(this.waystones.filter((w) => w.glow.visible).length);
    for (const w of this.waystones) {
      const on = w.id === active;
      if (on !== w.glowing) {
        w.glowing = on;
        w.glowSince = time;
      }
      const show = on && w.sprite.visible;
      w.glow.setVisible(show);
      w.pool.setVisible(show);
      if (!show) continue;
      const fade = this.reduced ? 1 : Math.min(1, (time - w.glowSince) / 400);
      w.glow.setAlpha(glowAlpha(time, this.reduced) * fade);
      w.pool.setAlpha(0.15 * fade);
    }
  }

  /** Hide static sprites outside the camera plus a margin; runs every few frames (04 §9). */
  private cull(): void {
    const view = this.cameras.main.worldView;
    this.visibleTrees.length = 0;
    for (const n of this.nodes) {
      const on = inView(view, n.x, n.y, CULL_MARGIN);
      n.sprite.setVisible(on);
      if (on && n.nodeId === 'young_tree' && !n.depleted) this.visibleTrees.push(n);
    }
    for (const p of this.props) p.setVisible(inView(view, p.x, p.y, CULL_MARGIN));
    for (const s of this.structureViews.values()) {
      const on = inView(view, s.x, s.y, CULL_MARGIN * 2);
      s.sprite.setVisible(on);
      s.flame?.setVisible(on);
      s.light?.setVisible(on);
    }
    for (const c of this.cacheViews.values()) c.setVisible(inView(view, c.x, c.y, CULL_MARGIN));
  }

  /** Keys come from the remappable bindings (02 §15); arrows stay a fixed movement alternate and F a fixed "use". */
  private setupKeyboard(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const K = Phaser.Input.Keyboard.KeyCodes;
    const bindings = this.runtime.settings.get().keyBindings;
    this.boundJson = JSON.stringify(bindings);
    const key = (action: BindingAction, fallback: number): Phaser.Input.Keyboard.Key => kb.addKey(toPhaserKeyCode(bindings[action]) ?? fallback);
    this.keys = {
      up: kb.addKey(K.UP),
      down: kb.addKey(K.DOWN),
      left: kb.addKey(K.LEFT),
      right: kb.addKey(K.RIGHT),
      w: key('moveUp', K.W),
      a: key('moveLeft', K.A),
      s: key('moveDown', K.S),
      d: key('moveRight', K.D),
    };
    const bind = (action: BindingAction, fallback: number, input: ActionName): void => {
      const k = key(action, fallback);
      k.on('down', () => this.runtime.press(input));
      k.on('up', () => this.runtime.release(input));
    };
    bind('attack', K.J, 'attack');
    bind('dodge', K.SPACE, 'dodge');
    bind('interact', K.E, 'interact');
    bind('ability', K.Q, 'ability');
    bind('craft', K.C, 'craft');
    key('map', K.M).on('down', () => this.runtime.toggleMap());
    key('inventory', K.I).on('down', () => this.runtime.toggleInventory());
    key('satchel', K.B).on('down', () => this.runtime.toggleSatchel());
    key('skills', K.K).on('down', () => this.runtime.toggleSkills());
    kb.addKey(K.F).on('down', () => this.runtime.submit({ type: 'item:use', hotbarSlot: this.activeHotbar }));
    key('rotate', K.R).on('down', () => this.runtime.submit({ type: 'place:rotate' }));
    key('confirm', K.ENTER).on('down', () => this.runtime.submit({ type: 'place:confirm' }));
    (['hotbar1', 'hotbar2', 'hotbar3', 'hotbar4', 'hotbar5'] as const).forEach((action, i) => key(action, K.ONE + i).on('down', () => this.selectHotbar(i)));
    // keep browser shortcuts working; only capture what the game uses
    kb.addCapture([K.UP, K.DOWN, K.LEFT, K.RIGHT, toPhaserKeyCode(bindings.dodge) ?? K.SPACE]);
  }

  /** Re-binds when the settings panel changes a key, without a reload. */
  private syncKeyBindings(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const json = JSON.stringify(this.runtime.settings.get().keyBindings);
    if (json === this.boundJson) return;
    kb.removeAllKeys(true, true);
    this.setupKeyboard();
  }

  private applyZoom(): void {
    const { width, height } = this.scale.gameSize;
    // ASSUMPTION: show roughly 24 tiles across on desktop, fewer on small screens, never below 1x
    const target = Math.min(width, height) / (TILE * 14);
    const zoom = Math.max(1, Math.min(2.5, target));
    this.cameras.main.setZoom(zoom);
  }

  override update(time: number, deltaMs: number): void {
    const dt = Math.min(MAX_DT, deltaMs / 1000);
    if (this.session.islandId !== this.islandId) {
      // the party sailed: rebuild the scene for the new island (04 §Island transitions)
      this.runtime.hud.set((h) => ({ ...h, ready: false }));
      this.scene.restart({ runtime: this.runtime, session: this.session });
      return;
    }
    const modal = this.runtime.ui.get();
    const blocked = modal.mapOpen || modal.settingsOpen || modal.satchelOpen || modal.inventoryOpen || modal.craftingOpen || modal.storageOpen || modal.skillsOpen || modal.travelOpen;
    this.drainUiCommands();

    if (this.keys) {
      const x = (this.keys.right.isDown || this.keys.d.isDown ? 1 : 0) - (this.keys.left.isDown || this.keys.a.isDown ? 1 : 0);
      const y = (this.keys.down.isDown || this.keys.s.isDown ? 1 : 0) - (this.keys.up.isDown || this.keys.w.isDown ? 1 : 0);
      this.runtime.setKeyMove(blocked ? 0 : x, blocked ? 0 : y);
    }

    this.consumeActions(blocked, time);
    const move = blocked ? { x: 0, y: 0 } : this.runtime.input.move;
    const before = this.session.player.position;
    this.session.move(move, dt);
    this.handleEvents(this.session.step(dt), time);
    if (this.session.islandId !== this.islandId) return;
    const p = this.session.player;
    this.bossState = bossFrame(this.session, p.position);
    const moving = p.position.x !== before.x || p.position.y !== before.y;

    if (p.lifeState !== this.lastLifeState) {
      this.lastLifeState = p.lifeState;
      if (p.lifeState === 'dead') this.setAnim('death', time);
    }
    if (p.lifeState === 'dead') this.anim = 'death';
    else {
      if (this.anim === 'death') this.setAnim('respawn', time);
      if (p.gather) this.anim = 'gather';
      else if (this.anim === 'gather') this.anim = 'idle';
      if (time >= this.animUntil && this.anim !== 'idle' && this.anim !== 'walk') this.anim = 'idle';
      if (this.anim === 'idle' || this.anim === 'walk') this.anim = moving ? 'walk' : 'idle';
    }
    this.syncSettings();
    this.frame += 1;
    if (this.frame % CULL_EVERY_FRAMES === 0) this.cull();
    this.renderPlayer(time);
    this.renderEnemies(time);
    this.bosses.update(time);
    this.renderParty(time);
    this.renderPlacement();
    this.renderEnvironment(time);
    this.renderHazards(time);
    this.trackStatus();
    if (this.openStorageId && !this.structureInReach(this.openStorageId)) this.closeStorage();

    const cell = `${worldToTile(p.position.x)},${worldToTile(p.position.y)}`;
    if (cell !== this.lastCell) {
      this.lastCell = cell;
      this.reveal();
    }
    if (this.fogDirty) this.drawFog();
    if (time - this.hudAt >= HUD_INTERVAL_MS) {
      this.hudAt = time;
      this.publishHud();
    }
    this.updateWaystones(time);
    this.maybeAutosave(time);
  }

  private consumeActions(blocked: boolean, time: number): void {
    const presses = this.runtime.input.presses;
    const fire = (action: ActionName, whenBlocked = false): boolean => {
      const changed = presses[action] !== this.seenPresses[action];
      this.seenPresses[action] = presses[action];
      return changed && (!blocked || whenBlocked);
    };
    if (fire('map')) this.runtime.toggleMap();
    if (fire('inventory')) this.runtime.toggleInventory();
    // C also closes the crafting panel it opened (like M, I, K and B), which `blocked` would otherwise swallow
    if (fire('craft', this.runtime.ui.get().craftingOpen)) this.runtime.toggleCrafting();
    if (fire('attack')) this.tryAttack(time);
    if (fire('dodge')) this.tryDodge(time);
    if (fire('ability')) this.tryAbility(time);
    if (fire('interact')) this.tryInteract(time);
  }

  private setAnim(anim: PlayerAnim, time: number): void {
    if (this.anim === 'death' && anim !== 'respawn') return;
    this.anim = anim;
    this.animUntil = time + ANIM_HOLD_MS[anim];
  }

  /** Reduced motion can change mid-session from the settings panel. */
  private syncSettings(): void {
    const reduced = this.runtime.settings.get().reducedMotion;
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    this.budget = effectBudget(detectPowerHints(), reduced);
    this.fx.setBudget(this.budget);
  }

  /**
   * Environment life (03 §11): leaves sway and drop from visible trees, water
   * shimmers, fires flicker and shed embers, dust motes drift by day and fog
   * drifts by night. Everything ambient is rate-limited by the effect budget.
   */
  private renderEnvironment(time: number): void {
    const cam = this.cameras.main;
    const view = cam.worldView;
    const dark = 1 - ambientLight(this.session.island.clock);
    this.night.setPosition(view.centerX, view.centerY).setSize(view.width + 64, view.height + 64).setFillStyle(0x2a2740, dark * 0.22);
    const ambient = this.fx.ambient;

    for (const s of this.structureViews.values()) {
      if (!s.flame || !s.flame.visible) continue;
      if (this.reduced) {
        const slow = 1 + Math.sin(time / 1000) * 0.03;
        s.flame.setScale(INV * slow, INV * slow).setAlpha(1);
        s.light?.setAlpha(0.95);
      } else {
        const f = 1 + Math.sin(time / 70 + s.x) * 0.06 + Math.sin(time / 190) * 0.04;
        s.flame.setScale(INV * (2 - f), INV * f).setAlpha(0.9 + Math.sin(time / 110) * 0.1);
        s.light?.setAlpha(0.88 + Math.sin(time / 130 + s.y) * 0.08);
        if (ambient > 0 && time - this.emberAt > EMBER_MS / ambient) {
          this.emberAt = time;
          this.fx.ember(s.x + (Math.random() - 0.5) * 10, s.y - 14);
        }
      }
    }

    if (this.reduced) return;
    for (const t of this.visibleTrees) {
      if (time < t.wobbleUntil) continue;
      t.sprite.setRotation(Math.sin(time / 900 + t.seed) * 0.022);
    }
    if (ambient <= 0) return;
    if (this.visibleTrees.length > 0 && time - this.leafAt > LEAF_MS / ambient) {
      this.leafAt = time;
      const t = this.visibleTrees[Math.floor(Math.random() * this.visibleTrees.length)];
      if (t) this.fx.leaf(t.x + (Math.random() - 0.5) * 30, t.y - 40 - Math.random() * 16);
    }
    if (time - this.shimmerAt > SHIMMER_MS / ambient) {
      this.shimmerAt = time;
      const { terrain } = this.island;
      for (let i = 0; i < 3; i += 1) {
        const tx = Math.floor((view.x + Math.random() * view.width) / TILE);
        const ty = Math.floor((view.y + Math.random() * view.height) / TILE);
        if (tx < 0 || ty < 0 || tx >= terrain.widthTiles || ty >= terrain.heightTiles) continue;
        const idx = terrain.tiles[ty * terrain.widthTiles + tx];
        if (idx !== undefined && WATER_TILE_INDICES.includes(idx)) this.fx.shimmer((tx + Math.random()) * TILE, (ty + Math.random()) * TILE);
      }
    }
    if (dark < 0.35 && time - this.moteAt > MOTE_MS / ambient) {
      this.moteAt = time;
      this.fx.mote(view.x + Math.random() * view.width, view.y + Math.random() * view.height);
    }
    if (dark > 0.3 && time - this.fogAt > FOG_MS / ambient) {
      this.fogAt = time;
      this.fx.fog(view.x + Math.random() * view.width, view.y + Math.random() * view.height);
    }
  }

  // ---- intents -------------------------------------------------------------

  private submit(command: Parameters<GameSession['apply']>[0], time: number): boolean {
    const r = this.session.apply(command);
    this.handleEvents(r.events, time);
    return r.accepted;
  }

  private tryAttack(time: number): void {
    if (this.placing) {
      this.runtime.submit({ type: 'place:confirm' });
      return;
    }
    const facing = this.session.player.facing;
    if (this.submit({ type: 'player:attack', facing }, time)) {
      this.setAnim('attack', time);
      this.drawSwing(facing);
    }
  }

  private tryDodge(time: number): void {
    const move = this.runtime.input.move;
    const dir = move.x !== 0 || move.y !== 0 ? move : facingVector(this.session.player.facing);
    if (this.submit({ type: 'player:dodge', direction: dir }, time)) this.setAnim('dodge', time);
  }

  private tryAbility(time: number): void {
    if (this.submit({ type: 'player:use_ability' }, time)) this.setAnim('ability', time);
  }

  private tryInteract(time: number): void {
    if (this.placing) {
      this.runtime.submit({ type: 'place:confirm' });
      return;
    }
    const t = this.target;
    if (!t) return;
    if (t.kind === 'waystone') {
      this.submit({ type: 'checkpoint:activate', entityId: t.id }, time);
      return;
    }
    if (t.kind === 'poi') {
      const poi = this.island.metadata.pois.find((p) => p.id === t.id);
      if (poi?.poiId === 'final_gate') {
        // gateEntityId is '' until the final island is generated: the POI id is the same entity. The server decides whether the relic fits; the client only offers the one it can see in the hotbar
        const gate = this.bossState.bossWorld?.gate ?? null;
        const offer = gate ? relicToDeliver(this.session.player.inventory, this.activeHotbar, gate) : null;
        if (gate && offer) this.submit({ type: 'gate:deliver', gateEntityId: gate.gateEntityId || poi.id, hotbarSlot: offer.hotbarSlot }, time);
        else {
          const p = gatePrompt(gate, offer);
          this.runtime.toast(p.blocked ? `${p.name}. ${p.blocked}.` : POI_BY_ID[poi.poiId].description, 'info');
        }
        return;
      }
      if (poi) this.runtime.toast(POI_BY_ID[poi.poiId].description, 'info');
      return;
    }
    if (t.kind === 'structure') {
      const s = this.session.island.structures[t.id];
      const info = s ? STRUCTURE_BY_ID[s.structureId as StructureId] : undefined;
      if (!s || !info) return;
      if (info.functions.includes('travel')) {
        this.runtime.setTravelOpen(true);
      } else if (info.functions.includes('storage')) {
        this.openStorageId = s.id;
        this.runtime.setStorageOpen(true);
      } else if (info.functions.includes('crafting_station') || info.functions.includes('cooking')) {
        this.runtime.toggleCrafting();
      }
      return;
    }
    const accepted = this.submit({ type: 'player:interact', targetEntityId: t.id }, time);
    if (accepted && t.kind === 'node') this.setAnim('gather', time);
  }

  private drainUiCommands(): void {
    const time = this.time.now;
    for (const cmd of this.runtime.drain()) {
      switch (cmd.type) {
        case 'hotbar:select':
          this.selectHotbar(cmd.slot);
          break;
        case 'inventory:move':
          this.submit({ type: 'inventory:move_item', from: cmd.from, to: cmd.to, quantity: cmd.quantity }, time);
          break;
        case 'item:use':
          this.submit({ type: 'player:use_item', hotbarSlot: cmd.hotbarSlot }, time);
          break;
        case 'craft':
          this.submit({ type: 'craft:request', recipeId: cmd.recipeId }, time);
          break;
        case 'place:start':
          this.placing = { structureId: cmd.structureId, rotation: 0 };
          this.runtime.closeAll();
          break;
        case 'place:rotate':
          if (this.placing) this.placing.rotation = ROTATIONS[(ROTATIONS.indexOf(this.placing.rotation) + 1) % ROTATIONS.length] ?? 0;
          break;
        case 'place:confirm':
          this.confirmPlacement(time);
          break;
        case 'place:cancel':
          this.placing = null;
          break;
        case 'storage:move':
          this.submit({ type: 'storage:move_item', structureEntityId: cmd.structureEntityId, from: cmd.from, to: cmd.to }, time);
          break;
        case 'storage:close':
          this.closeStorage();
          break;
        case 'checkpoint:activate':
          this.submit({ type: 'checkpoint:activate', entityId: cmd.entityId }, time);
          break;
        case 'respawn':
          this.submit({ type: 'player:respawn' }, time);
          break;
        case 'skill:unlock':
          this.submit({ type: 'skill:unlock', skillNodeId: cmd.skillNodeId }, time);
          break;
        case 'travel': {
          const name = ISLAND_TEMPLATE_BY_ID[this.templateFor(cmd.destinationIslandId)].name;
          this.runtime.closeAll();
          if (this.submit({ type: 'island:travel', dockEntityId: cmd.dockEntityId, destinationIslandId: cmd.destinationIslandId }, time)) this.runtime.toast(`Sailing to ${name}…`, 'info');
          break;
        }
        default:
          break;
      }
    }
  }

  private closeStorage(): void {
    this.openStorageId = null;
    if (this.runtime.ui.get().storageOpen) this.runtime.setStorageOpen(false);
  }

  private selectHotbar(slot: number): void {
    if (slot < 0 || slot >= BALANCE.inventory.hotbarSlots) return;
    this.activeHotbar = slot;
  }

  // ---- placement -----------------------------------------------------------

  private placementOrigin(): TileCoord | null {
    if (!this.placing) return null;
    const info = STRUCTURE_BY_ID[this.placing.structureId];
    const rot = this.placing.rotation;
    const w = rot === 90 || rot === 270 ? info.footprint.height : info.footprint.width;
    const h = rot === 90 || rot === 270 ? info.footprint.width : info.footprint.height;
    const p = this.session.player;
    const dir = facingVector(p.facing);
    // ASSUMPTION: the ghost sits 1.5 tiles ahead of the player, centred on the footprint
    const cx = p.position.x + dir.x * TILE * 1.5;
    const cy = p.position.y + dir.y * TILE * 1.5;
    return { tx: Math.round(cx / TILE - w / 2), ty: Math.round(cy / TILE - h / 2) };
  }

  private renderPlacement(): void {
    this.ghost.clear();
    if (!this.placing) {
      this.placingView = null;
      return;
    }
    const origin = this.placementOrigin();
    if (!origin) return;
    const info = STRUCTURE_BY_ID[this.placing.structureId];
    const result = validatePlacement({
      player: this.session.player.position,
      origin,
      structure: info,
      rotation: this.placing.rotation,
      isBuildable: this.session.env.isBuildable,
      occupied: occupancyLookup(this.session.island, content),
      maxRangeUnits: PLACEMENT_RANGE_UNITS,
    });
    const hasKit = this.session.player.inventory.slots.some((s) => s?.itemId === info.kitItemId);
    const needsDock = info.functions.includes('travel') && !result.tiles.some((t) => this.session.env.isDock(t.tx, t.ty));
    const valid = result.ok && hasKit && !needsDock;
    const colour = valid ? 0x5f7a4f : 0xff6b5a;
    this.ghost.fillStyle(colour, 0.35);
    this.ghost.lineStyle(2, colour, 0.9);
    for (const t of result.tiles) {
      this.ghost.fillRect(t.tx * TILE, t.ty * TILE, TILE, TILE);
      this.ghost.strokeRect(t.tx * TILE + 1, t.ty * TILE + 1, TILE - 2, TILE - 2);
    }
    const reason = !hasKit ? `Needs ${itemName(info.kitItemId ?? undefined)}` : !result.ok ? rejectText(result.reason) : needsDock ? 'Must sit on a shoreline dock tile' : null;
    this.placingView = { structureId: this.placing.structureId, tile: origin, rotation: this.placing.rotation, valid, reason };
  }

  private confirmPlacement(time: number): void {
    if (!this.placing) return;
    const origin = this.placementOrigin();
    if (!origin) return;
    const ok = this.submit({ type: 'structure:place', structureId: this.placing.structureId, tile: origin, rotation: this.placing.rotation }, time);
    if (ok) this.placing = null;
  }

  // ---- events --------------------------------------------------------------

  private handleEvents(events: SimEvent[], time: number): void {
    for (const e of events) {
      this.handleEvent(e, time);
      this.runtime.emit({ kind: 'sim', event: e, self: !('playerId' in e) || e.playerId === this.session.playerId });
    }
  }

  private handleEvent(e: SimEvent, time: number): void {
    const settings = this.runtime.settings.get();
    const reduced = settings.reducedMotion;
    const noFlash = reduced || settings.reducedFlash;
    switch (e.type) {
      case 'player:damaged':
        this.playerHurt(e.playerId, e.amount, '#ff6b5a', time, noFlash, reduced);
        break;
      case 'hazard:damaged': {
        // same hit feedback as any damage (flash, shake and float text all respect reduced flash and motion), coloured by the source
        this.playerHurt(e.playerId, e.amount, e.hazardId === 'poison_pool' ? '#b5c453' : '#ff6b5a', time, noFlash, reduced);
        if (e.playerId === this.session.playerId) this.explainHazard(e.hazardId);
        break;
      }
      case 'player:status': {
        if (e.playerId !== this.session.playerId) break;
        this.runtime.toast(statusToast(e.status, e.active, e.untilWorldSeconds, this.session.island.worldSeconds), 'info');
        break;
      }
      case 'player:attacked':
        if (e.playerId !== this.session.playerId) this.remoteTransient(e.playerId, 'attack', time);
        break;
      case 'player:dodged':
        if (e.playerId !== this.session.playerId) this.remoteTransient(e.playerId, 'dodge', time);
        break;
      case 'player:ability': {
        const who = e.playerId === this.session.playerId ? this.session.player : this.session.island.players[e.playerId];
        if (e.playerId !== this.session.playerId) this.remoteTransient(e.playerId, 'ability', time);
        if (who) this.fx.ring(who.position.x, who.position.y + FOOT_Y, 0x8299a3, 18);
        break;
      }
      case 'player:died':
        if (e.playerId !== this.session.playerId) {
          this.runtime.toast(`${this.nameOf(e.playerId)} fell.`, 'warn');
          break;
        }
        this.runtime.toast('You fell. Your supplies were dropped nearby.', 'warn');
        this.setAnim('death', time);
        this.placing = null;
        this.closeStorage();
        this.markDirty();
        break;
      case 'player:respawned':
        if (e.playerId === this.session.playerId) this.setAnim('respawn', time);
        else this.remoteTransient(e.playerId, 'respawn', time);
        this.fx.ring(e.position.x, e.position.y + FOOT_Y, 0xe7ddc5, 16);
        this.fx.dustPuff(e.position.x, e.position.y + FOOT_Y, 4);
        this.markDirty();
        break;
      case 'player:ate':
        if (e.playerId === this.session.playerId) this.runtime.toast(`Ate ${itemName(e.itemId)}`, 'pickup');
        this.markDirty();
        break;
      case 'player:healed':
        if (e.playerId === this.session.playerId) this.floatText(this.session.player.position, `+${Math.round(e.amount)}`, '#5f7a4f');
        break;
      case 'player:skill':
        if (e.playerId === this.session.playerId) this.runtime.toast(`Learned ${SKILL_NODE_BY_ID[e.skillNodeId as SkillNodeId]?.name ?? e.skillNodeId}`, 'info');
        this.markDirty();
        break;
      case 'island:transition':
        this.runtime.toast(`The party sails to ${ISLAND_TEMPLATE_BY_ID[this.templateFor(e.toIslandId)].name}.`, 'info');
        this.markDirty();
        break;
      case 'player:milestone': {
        if (e.playerId !== this.session.playerId) break;
        const m = e.milestoneId in MILESTONE_BY_ID ? MILESTONE_BY_ID[e.milestoneId as keyof typeof MILESTONE_BY_ID] : null;
        this.runtime.toast(`Milestone: ${m?.name ?? e.milestoneId}${e.skillPoints > 0 ? ` (+${e.skillPoints} SP)` : ''}`, 'info');
        this.markDirty();
        break;
      }
      case 'player:recipe_unlocked': {
        if (e.playerId !== this.session.playerId) break;
        const r = e.recipeId in RECIPE_BY_ID ? RECIPE_BY_ID[e.recipeId as RecipeId] : null;
        this.runtime.toast(`New recipe: ${r ? itemName(r.output.itemId) : e.recipeId}`, 'info');
        break;
      }
      case 'player:starving':
        if (e.playerId === this.session.playerId) this.runtime.toast('You are starving. Eat something.', 'warn');
        break;
      case 'node:harvested': {
        const view = this.nodeById.get(e.nodeEntityId);
        const granted = e.granted.map((st) => `+${st.quantity} ${itemName(st.itemId)}`).join(', ');
        if (e.playerId === this.session.playerId) this.runtime.toast(granted, 'pickup');
        if (view) {
          this.floatText(tileCenter(view.tile.tx, view.tile.ty), granted, '#d9b96c');
          this.wobble(view, time);
          this.fx.gatherImpact(view.x, view.y - 10, this.debrisTint(view.nodeId));
          this.fx.pickupPop(view.x, view.y - 12);
        }
        this.refreshNodeVisual(e.nodeEntityId);
        this.markDirty();
        break;
      }
      case 'node:regrown':
        this.refreshNodeVisual(e.nodeEntityId);
        break;
      case 'tool:broke':
        if (e.playerId === this.session.playerId) this.runtime.toast(`${itemName(e.itemId)} broke`, 'warn');
        break;
      case 'craft:completed':
        if (e.playerId === this.session.playerId) this.runtime.toast(`Crafted ${e.output.quantity > 1 ? `${e.output.quantity}× ` : ''}${itemName(e.output.itemId)}`, 'pickup');
        this.markDirty();
        break;
      case 'structure:placed': {
        const s = this.session.island.structures[e.structureEntityId] ?? e.structure;
        this.addStructureView(s);
        const placed = this.structureViews.get(s.id);
        if (placed) this.fx.dustPuff(placed.x, placed.y, 6);
        this.runtime.toast(`Built ${STRUCTURE_BY_ID[e.structureId as StructureId]?.name ?? e.structureId}`, 'info');
        this.markDirty();
        break;
      }
      case 'structure:storage':
        this.markDirty();
        break;
      case 'enemy:damaged': {
        const v = this.enemyViews.get(e.enemyEntityId);
        const en = this.session.island.enemies[e.enemyEntityId];
        if (en) this.floatText(en.position, `-${e.amount}`, '#e7ddc5');
        if (!v || !en) break;
        v.hitUntil = time + 140;
        const hitter = e.byPlayerId === this.session.playerId ? this.session.player : this.session.island.players[e.byPlayerId];
        if (hitter) {
          const dx = en.position.x - hitter.position.x;
          const dy = en.position.y - hitter.position.y;
          const len = Math.hypot(dx, dy) || 1;
          v.kickX = (dx / len) * 6;
          v.kickY = (dy / len) * 6;
        }
        this.fx.hitSpark(en.position.x, en.position.y - 6);
        this.hitReaction(v.sprite, en.position, noFlash);
        break;
      }
      case 'enemy:died': {
        const en = this.session.island.enemies[e.enemyEntityId];
        this.runtime.toast(`${e.byPlayerId === this.session.playerId ? 'Defeated' : `${this.nameOf(e.byPlayerId ?? '')} defeated`} ${en ? enemyName(en.enemyId) : 'enemy'}`, 'info');
        if (en) this.enemyDrop(en, e.position);
        this.markDirty();
        break;
      }
      case 'enemy:attack': {
        const en = this.session.island.enemies[e.enemyEntityId];
        if (en) this.fx.dustPuff(en.position.x, en.position.y + ENEMY_FOOT_Y, e.attack === 'slam' ? 8 : 3);
        break;
      }
      case 'cache:created':
        this.addCacheView(e.cache.id, e.cache.position);
        break;
      case 'cache:expired':
        this.cacheViews.get(e.cacheId)?.destroy();
        this.cacheViews.delete(e.cacheId);
        break;
      case 'enemy:telegraph': {
        // wind-up tell: a ground ring plus the posture change in enemyPose, never colour alone (03 §9)
        const en = this.session.island.enemies[e.enemyEntityId];
        if (!en) break;
        this.fx.ring(en.position.x, en.position.y + ENEMY_FOOT_Y, 0xd9b96c, 16, TELEGRAPH_DEPTH);
        this.fx.dustPuff(en.position.x, en.position.y + ENEMY_FOOT_Y, 2);
        break;
      }
      case 'cache:recovered': {
        this.cacheViews.get(e.cacheId)?.destroy();
        this.cacheViews.delete(e.cacheId);
        const got = e.items.map((st) => `+${st.quantity} ${itemName(st.itemId)}`).join(', ');
        if (e.playerId === this.session.playerId) this.runtime.toast(got || 'Recovered cache', 'pickup');
        this.markDirty();
        break;
      }
      case 'clock:phase':
        if (e.phase === 'dusk') this.runtime.toast(`Dusk. Night falls in ${Math.round(secondsUntilNight(this.session.island.clock))}s.`, 'warn');
        else if (e.phase === 'night') this.runtime.toast('Night. Stay near the fire.', 'warn');
        else if (e.phase === 'dawn') this.runtime.toast('Dawn breaks.', 'info');
        this.markDirty();
        break;
      case 'player:checkpoint_set':
        // online, NetSession toasts this itself; a local session hands it here
        if (e.playerId === this.session.playerId && this.session.kind === 'local') this.runtime.toast(checkpointToast(e.checkpoint, e.source), 'info');
        break;
      case 'boss:spawned':
      case 'boss:engaged':
      case 'boss:damaged':
      case 'boss:phase':
        this.bosses.handleEvent(e, time);
        if (e.type === 'boss:spawned' && e.boss.isEcho) this.runtime.toast(`An echo of ${bossLabel(e.boss.bossId)} rises.`, 'warn', true);
        break;
      case 'boss:reset':
        if (this.bossState.bosses.some((b) => b.id === e.bossEntityId)) this.runtime.toast(`${bossLabel(e.bossId)} returns to its post.`, 'info');
        break;
      case 'boss:defeated':
        this.mapBossStale = true;
        // world-wide: the toast is for everyone, the death animation only for this island
        if (e.islandId === this.islandId) this.bosses.handleEvent(e, time);
        this.runtime.toast(`${defeatText(e)}${e.islandId !== this.islandId ? ` (${this.islandName(e.islandId)})` : ''}`, 'info', true);
        this.markDirty();
        break;
      case 'boss:announced':
        this.mapBossStale = true;
        this.runtime.toast(announceText(e.bossId, this.islandName(e.islandId)), 'warn', true);
        break;
      case 'boss:departed':
        this.mapBossStale = true;
        this.runtime.toast(departText(e.bossId, this.islandName(e.islandId), e.reason), 'info', true);
        break;
      case 'player:pulled':
        // the session already moved the player; the beat is a dust puff where they landed
        this.fx.dustPuff(e.position.x, e.position.y + FOOT_Y, 5);
        break;
      case 'player:affliction':
        if (e.playerId === this.session.playerId && e.active) this.runtime.toast(afflictionToast(e.status, e.magnitude), 'warn');
        break;
      case 'relic:delivered':
        this.mapBossStale = true;
        this.runtime.toast(deliveredText(e.itemId, e.deliveredRelicIds, e.requiredRelicIds), 'info', true);
        this.fx.ring(this.session.player.position.x, this.session.player.position.y + FOOT_Y, 0xd9b96c, 24);
        this.markDirty();
        break;
      case 'gate:opened':
        this.mapBossStale = true;
        this.runtime.toast('The Final Gate opens. Something waits beyond.', 'warn', true);
        if (!this.reduced) this.cameras.main.shake(400, 0.005);
        break;
      case 'command:rejected':
        if (e.playerId === this.session.playerId) this.runtime.toast(e.reason === 'MISSING_TOOL' ? this.missingToolFor(this.target) : rejectText(e.reason), 'warn');
        break;
      default:
        break;
    }
  }

  /** Hit feedback shared by combat and hazard damage. Reduced flash swaps the colour pop for a ring; reduced motion drops the shake. */
  private playerHurt(playerId: string, amount: number, colour: string, time: number, noFlash: boolean, reduced: boolean): void {
    if (playerId !== this.session.playerId) {
      this.remoteTransient(playerId, 'hit', time);
      return;
    }
    this.setAnim('hit', time);
    this.floatText(this.session.player.position, `-${amount}`, colour);
    this.hitReaction(this.playerSprite, this.session.player.position, noFlash);
    if (!reduced) this.cameras.main.shake(120, 0.004);
  }

  /** One toast per hazard, the first time it hurts (or, for the cold, bites) this player in this browser. */
  private explainHazard(hazardId: string): void {
    const text = takeHazardHint(this.seenHints, hazardId);
    if (!text) return;
    saveSeenHints(typeof localStorage === 'undefined' ? undefined : localStorage, this.seenHints);
    this.runtime.toast(text, 'info');
  }

  /** The cold has no damage event: its first bite is the server's `chilled` flag turning on. */
  private trackStatus(): void {
    const chilled = this.session.player.chilled === true;
    if (chilled && !this.wasChilled) this.explainHazard('cold');
    this.wasChilled = chilled;
  }

  private debrisTint(nodeId: ResourceNodeId): number {
    if (nodeId === 'young_tree') return TREE_DEBRIS_TINT[this.treeSkin] ?? 0x80614c;
    return NODE_DEBRIS_TINT[nodeId] ?? 0xb6a477;
  }

  /** "Needs a better pickaxe (tier 2)" for the node the player is aiming at; the server's rejection decides, this only words it. */
  private missingToolFor(target: Target | null): string {
    const node = target?.kind === 'node' ? this.session.island.nodes[target.id] : undefined;
    const info = node ? content.node(node.nodeId) : undefined;
    return missingToolText(info?.requiredTool ?? null, this.session.player.inventory, (id) => content.item(id));
  }

  // ---- rendering -----------------------------------------------------------

  /** Attack arc: sweeps across the swing over ~140 ms then fades (03 §11 attack arc/impact). */
  private drawSwing(facing: Facing): void {
    const dir = facingVector(facing);
    const a = Math.atan2(dir.y, dir.x);
    const start = a - ATTACK_ARC_RADIANS / 2;
    const draw = (t: number): void => {
      this.swing.clear();
      this.swing.lineStyle(3, 0xe7ddc5, 0.9);
      this.swing.beginPath();
      this.swing.arc(0, 0, ATTACK_RANGE_UNITS * 0.8, start, start + ATTACK_ARC_RADIANS * Math.max(0.05, t), false);
      this.swing.strokePath();
    };
    this.tweens.killTweensOf(this.swingProgress);
    this.swingProgress.t = 0;
    this.swing.setAlpha(1);
    if (this.reduced) {
      draw(1);
      this.tweens.add({ targets: this.swing, alpha: 0, duration: 180, onComplete: () => this.swing.clear().setAlpha(1) });
      return;
    }
    this.tweens.add({
      targets: this.swingProgress,
      t: 1,
      duration: 140,
      ease: 'Quad.easeOut',
      onUpdate: () => draw(this.swingProgress.t),
      onComplete: () => this.tweens.add({ targets: this.swing, alpha: 0, duration: 120, onComplete: () => this.swing.clear().setAlpha(1) }),
    });
  }

  /** Apply a pose on top of the texture scale, keeping the foot anchor fixed. */
  private applyPose(sprite: Phaser.GameObjects.Image, pose: Pose, footY: number, flip: boolean): void {
    sprite.setPosition(pose.x, footY + pose.y).setScale(INV * pose.sx, INV * pose.sy).setRotation(pose.rot).setAlpha(pose.alpha).setFlipX(flip);
  }

  /** Procedural animation driven by the PlayerAnim state machine (03 §7). */
  private renderPlayer(time: number): void {
    const p = this.session.player;
    this.player.setPosition(p.position.x, p.position.y).setDepth(p.position.y);
    const dir = facingVector(p.facing);
    this.facingArrow.setPosition(dir.x * 18, 20 + dir.y * 6).setRotation(Math.atan2(dir.y, dir.x));
    const pose = playerPose(this.pose, this.anim, time, Math.max(0, this.animUntil - time), this.reduced);
    if (time < p.invulnerableUntil * 1000 && this.anim !== 'dodge') pose.alpha = Math.min(pose.alpha, 0.8);
    this.applyPose(this.playerSprite, pose, FOOT_Y, dir.x < 0);
    if (p.gather && this.runtime.settings.get().interactMode === 'hold' && !this.runtime.input.held.interact) {
      // 02 §15 hold/tap option: releasing the key stops the harvest (no yield, nothing consumed)
      this.session.apply({ type: 'player:cancel_gather' });
    }
    if (p.gather && time - this.gatherHitAt > GATHER_HIT_MS) {
      // tool impact cadence while gathering: debris at the node and a small wobble
      this.gatherHitAt = time;
      const node = this.nodeById.get(p.gather.nodeEntityId);
      if (node) {
        this.fx.gatherImpact(node.x, node.y - 10, this.debrisTint(node.nodeId));
        this.wobble(node, time, 3);
      }
    }
  }

  /** Other party members share the pose maths; transient states come from their events. */
  private renderParty(time: number): void {
    const players = this.session.island.players;
    for (const [id, view] of this.playerViews) {
      if (!players[id]) {
        view.container.destroy();
        this.playerViews.delete(id);
      }
    }
    for (const p of Object.values(players)) {
      if (p.id === this.session.playerId) continue;
      let view = this.playerViews.get(p.id);
      if (!view) view = this.addPlayerView(p);
      const moving = p.position.x !== view.lastX || p.position.y !== view.lastY;
      view.lastX = p.position.x;
      view.lastY = p.position.y;
      view.container.setPosition(p.position.x, p.position.y).setDepth(p.position.y);
      if (view.anim && time >= view.animUntil) view.anim = null;
      const anim = remoteAnim(p.lifeState, p.gather !== null, moving, view.anim);
      const pose = playerPose(this.pose, anim, time, Math.max(0, view.animUntil - time), this.reduced);
      this.applyPose(view.sprite, pose, FOOT_Y, facingVector(p.facing).x < 0);
    }
  }

  private remoteTransient(playerId: string, anim: PlayerAnim, time: number): void {
    const view = this.playerViews.get(playerId);
    if (!view) return;
    view.anim = anim;
    view.animUntil = time + ANIM_HOLD_MS[anim];
  }

  private addPlayerView(p: SimPlayer): PlayerView {
    const shadow = this.add.image(0, FOOT_Y - 2, TEX.playerShadow);
    const sprite = this.add.image(0, FOOT_Y, TEX.player(p.characterId)).setOrigin(0.5, 1).setScale(INV);
    const label = this.add.text(0, -32, p.displayName, { fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#e7ddc5', stroke: '#20232b', strokeThickness: 3 }).setOrigin(0.5, 1);
    const container = this.add.container(p.position.x, p.position.y, [shadow, sprite, label]).setDepth(p.position.y);
    const view: PlayerView = { container, sprite, label, anim: null, animUntil: 0, lastX: p.position.x, lastY: p.position.y };
    this.playerViews.set(p.id, view);
    return view;
  }

  private renderEnemies(time: number): void {
    const enemies = this.session.island.enemies;
    for (const [id, view] of this.enemyViews) {
      if (!enemies[id]) {
        view.container.destroy();
        view.telegraph.destroy();
        this.enemyViews.delete(id);
      }
    }
    for (const e of Object.values(enemies)) {
      let view = this.enemyViews.get(e.id);
      if (!view) view = this.addEnemyView(e);
      const info = ENEMY_BY_ID[e.enemyId as keyof typeof ENEMY_BY_ID];
      const visible = e.ai !== 'dead';
      view.container.setVisible(visible);
      view.telegraph.setVisible(visible);
      if (!visible) continue;
      view.container.setPosition(e.position.x + view.kickX, e.position.y + view.kickY).setDepth(e.position.y);
      view.kickX *= 0.8;
      view.kickY *= 0.8;
      const west = e.facing === 'w' || e.facing === 'nw' || e.facing === 'sw';
      const dirX = e.attackDir.x !== 0 ? e.attackDir.x : west ? -1 : 1;
      const pose = enemyPose(this.pose, e.enemyId, enemyMotion(e.ai), time, dirX, view.seed, this.reduced);
      this.applyPose(view.sprite, pose, ENEMY_FOOT_Y, west);
      if (time >= view.hitUntil) {
        if (e.ai === 'return') view.sprite.setTint(0x8299a3);
        else view.sprite.clearTint();
      }
      if (e.ai === 'recovery' && view.lastAi === 'attack') this.fx.dustPuff(e.position.x, e.position.y + ENEMY_FOOT_Y, 2);
      view.lastAi = e.ai;
      view.bar.clear();
      if (info && e.health < info.health) {
        const w = 36;
        const top = ENEMY_FOOT_Y - view.sprite.displayHeight - 10;
        view.bar.fillStyle(0x20232b, 0.8).fillRect(-w / 2, top, w, 5);
        view.bar.fillStyle(0xff6b5a, 1).fillRect(-w / 2, top, w * Math.max(0, e.health / info.health), 5);
      }
      view.telegraph.clear();
      view.telegraph.setPosition(e.position.x, e.position.y + ENEMY_FOOT_Y);
      if (e.ai === 'telegraph' || e.ai === 'attack') this.drawTelegraph(view.telegraph, e, time);
    }
  }

  /** Hit flash with a reduced-flash alternative: a brief outline ring and scale pulse instead of a colour pop. */
  private hitReaction(sprite: Phaser.GameObjects.Image, at: Vec2, reduced: boolean): void {
    if (reduced) {
      this.fx.ring(at.x, at.y + FOOT_Y, 0xe7ddc5, 12);
      return;
    }
    sprite.setTintFill(0xffffff);
    this.time.delayedCall(60, () => sprite.setTint(0xff6b5a));
    this.time.delayedCall(140, () => sprite.clearTint());
  }

  /** Short, readable drop (03 §9): a detached copy of the sprite keels over and fades while the sim hides the enemy. */
  private enemyDrop(en: SimEnemy, at: Vec2): void {
    const view = this.enemyViews.get(en.id);
    const ghost = this.add.image(at.x, at.y + ENEMY_FOOT_Y, TEX.enemy(en.enemyId)).setOrigin(0.5, 1).setScale(INV).setDepth(at.y).setFlipX(view?.sprite.flipX ?? false);
    this.fx.dustPuff(at.x, at.y + ENEMY_FOOT_Y, 5);
    this.tweens.add({ targets: ghost, alpha: 0, rotation: this.reduced ? 0 : Math.PI / 2, y: at.y + ENEMY_FOOT_Y + 4, duration: 360, ease: 'Quad.easeIn', onComplete: () => ghost.destroy() });
  }

  /** Attack telegraphs are shapes on the ground, readable without colour (03 §11). */
  private drawTelegraph(g: Phaser.GameObjects.Graphics, e: SimEnemy, time: number): void {
    const pulse = e.ai === 'telegraph' ? 0.35 + 0.25 * Math.abs(Math.sin(time / 90)) : 0.75;
    const colour = e.ai === 'telegraph' ? 0xd9b96c : 0xff6b5a;
    g.lineStyle(2, colour, 0.9);
    g.fillStyle(colour, pulse * 0.5);
    const a = Math.atan2(e.attackDir.y, e.attackDir.x);
    switch (e.attack) {
      case 'charge':
        g.fillRect(0, -12, 220, 24);
        g.strokeRect(0, -12, 220, 24);
        g.setRotation(a);
        break;
      case 'lunge':
        g.fillRect(0, -10, 70, 20);
        g.strokeRect(0, -10, 70, 20);
        g.setRotation(a);
        break;
      case 'slam':
        g.setRotation(0);
        g.fillCircle(0, 0, 70);
        g.strokeCircle(0, 0, 70);
        break;
      case 'sweep':
        g.setRotation(0);
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, 80, a - Math.PI / 2, a + Math.PI / 2, false);
        g.closePath();
        g.fillPath();
        g.strokePath();
        break;
      default:
        break;
    }
  }

  private addEnemyView(e: SimEnemy): EnemyView {
    const key = this.textures.exists(TEX.enemy(e.enemyId)) ? TEX.enemy(e.enemyId) : TEX.enemy('gloam_mite');
    const telegraph = this.add.graphics().setDepth(TELEGRAPH_DEPTH);
    const shadow = this.add.image(0, ENEMY_FOOT_Y, TEX.playerShadow).setAlpha(0.6);
    const sprite = this.add.image(0, ENEMY_FOOT_Y, key).setOrigin(0.5, 1).setScale(INV);
    const bar = this.add.graphics();
    const container = this.add.container(e.position.x, e.position.y, [shadow, sprite, bar]).setDepth(e.position.y);
    const view: EnemyView = { container, sprite, bar, telegraph, hitUntil: 0, seed: (e.position.x * 7 + e.position.y * 3) % 89, lastAi: e.ai, kickX: 0, kickY: 0 };
    this.enemyViews.set(e.id, view);
    return view;
  }

  private addStructureView(s: StructureState): void {
    if (this.structureViews.has(s.id)) return;
    const info = STRUCTURE_BY_ID[s.structureId as StructureId];
    if (!info) return;
    const c = footprintCenter(s.tile, info.footprint, s.rotation);
    const key = this.textures.exists(TEX.structure(s.structureId)) ? TEX.structure(s.structureId) : TEX.structure('campfire');
    const y = c.y + TILE * 0.5;
    const sprite = this.add.image(c.x, y, key).setOrigin(0.5, 1).setScale(INV).setDepth(y);
    let light: Phaser.GameObjects.Image | null = null;
    let flame: Phaser.GameObjects.Image | null = null;
    if (info.lightRadiusUnits) {
      light = this.add.image(c.x, c.y, TEX.light).setBlendMode(Phaser.BlendModes.ADD).setDepth(LIGHT_DEPTH);
      light.setDisplaySize(info.lightRadiusUnits * 2, info.lightRadiusUnits * 2);
      // the flame is its own sprite so it can flicker over the static ring (03 §11 fire flicker)
      flame = this.add.image(c.x, c.y + 6, TEX.campfireFlame).setOrigin(0.5, 1).setScale(INV).setDepth(y + 1);
    }
    this.structureViews.set(s.id, { sprite, light, flame, x: c.x, y: c.y });
    this.publishMap();
  }

  private addCacheView(id: string, position: Vec2): void {
    if (this.cacheViews.has(id)) return;
    const img = this.add.image(position.x, position.y + 8, TEX.cache).setOrigin(0.5, 1).setScale(INV).setDepth(position.y + 8);
    this.cacheViews.set(id, img);
  }

  private reveal(): void {
    const pos = this.session.player.position;
    const tile = { tx: worldToTile(pos.x), ty: worldToTile(pos.y) };
    const result = revealAround(this.discovery, tile, VISION_TILES);
    this.discovery = result.discovery;
    if (result.newlyRevealed > 0) this.markDirty();
    this.session.setDiscovery?.(this.islandId, this.discovery);
    const next = new Set<string>();
    const d = this.discovery;
    const r = VISION_TILES / d.cellSizeTiles;
    const pc = { x: pos.x / TILE / d.cellSizeTiles, y: pos.y / TILE / d.cellSizeTiles };
    for (let cy = Math.max(0, Math.floor(pc.y - r - 1)); cy <= Math.min(d.cellsHigh - 1, Math.ceil(pc.y + r + 1)); cy += 1) {
      for (let cx = Math.max(0, Math.floor(pc.x - r - 1)); cx <= Math.min(d.cellsWide - 1, Math.ceil(pc.x + r + 1)); cx += 1) {
        if (Math.hypot(cx + 0.5 - pc.x, cy + 0.5 - pc.y) <= r) next.add(cellKey(cx, cy));
      }
    }
    this.visible = next;
    this.fogDirty = true;
    this.publishMap();
  }

  /** Three fog states (02 §4): unexplored opaque, discovered dimmed, visible clear. Night shrinks clear vision. */
  private drawFog(): void {
    this.fogDirty = false;
    const d = this.discovery;
    const size = d.cellSizeTiles * TILE;
    this.fog.clear();
    for (let cy = 0; cy < d.cellsHigh; cy += 1) {
      for (let cx = 0; cx < d.cellsWide; cx += 1) {
        const key = cellKey(cx, cy);
        if (this.visible.has(key)) continue;
        const discovered = isCellDiscovered(d, cx, cy);
        this.fog.fillStyle(0x20232b, discovered ? 0.55 : 1);
        this.fog.fillRect(cx * size, cy * size, size, size);
      }
    }
  }

  private publishMap(): void {
    this.mapBossStale = false;
    this.mapBossWorld = this.bossState.bossWorld;
    const { terrain, metadata } = this.island;
    const d = this.discovery;
    const discoveredAt = (t: TileCoord): boolean => isCellDiscovered(d, Math.floor(t.tx / d.cellSizeTiles), Math.floor(t.ty / d.cellSizeTiles));
    const pos = this.session.player.position;
    const campfires = Object.values(this.session.island.structures).filter((s) => STRUCTURE_BY_ID[s.structureId as StructureId]?.functions.includes('camp_anchor'));
    const checkpoint = this.session.player.checkpoint;
    const cpView = checkpointOnMap(
      checkpoint,
      {
        viewedIslandId: this.islandId,
        spawnTile: metadata.spawnTile,
        waystones: metadata.pois.filter((p) => p.poiId === WAYSTONE_POI_ID).map((p) => ({ id: p.id, tile: p.interactTile })),
        campfires: campfires.map((s) => ({ id: s.id, tile: s.tile })),
      },
      (id) => this.islandName(id),
    );
    // the camp triangle sits on the checkpoint campfire when there is one, so the badge lands on its own icon
    const camp = (cpView.marker?.anchor === 'campfire' ? campfires.find((s) => s.id === checkpoint.entityId) : undefined) ?? campfires[0];
    // skills reveal matching nodes around the player (05 §11 Trail Sense / Forager's Eye)
    const reveal = skillModifiers(this.session.player, content).revealNodes;
    const revealedNodes: { nodeId: ResourceNodeId; tile: TileCoord }[] = [];
    if (reveal.length > 0) {
      for (const n of this.nodes) {
        const tags = RESOURCE_NODE_BY_ID[n.nodeId].tags;
        const c = tileCenter(n.tile.tx, n.tile.ty);
        const dist = Math.hypot(c.x - pos.x, c.y - pos.y);
        if (reveal.some((r) => dist <= r.radiusUnits && r.nodeTags.some((t) => tags.includes(t)))) revealedNodes.push({ nodeId: n.nodeId, tile: n.tile });
      }
    }
    this.runtime.map.set({
      widthTiles: terrain.widthTiles,
      heightTiles: terrain.heightTiles,
      terrain: terrain.tiles,
      discovery: d,
      visible: this.visible,
      player: { tx: worldToTile(pos.x), ty: worldToTile(pos.y) },
      spawn: metadata.spawnTile,
      camp: camp ? camp.tile : null,
      docks: metadata.dockTiles,
      hazards: placedHazards(metadata.hazards).map((h): MapHazardMarker => ({ hazardId: h.hazardId, name: HAZARD_BY_ID[h.hazardId].name, tile: h.tile, radiusTiles: h.radiusTiles, discovered: discoveredAt(h.tile) })),
      pois: metadata.pois.map((p) => ({ poiId: p.poiId, name: POI_BY_ID[p.poiId].name, tile: p.interactTile, discovered: discoveredAt(p.interactTile) })),
      revealedNodes,
      checkpoint: cpView.marker,
      checkpointElsewhere: cpView.elsewhere,
      boss: mapBossInfo(this.bossState.bossWorld, this.islandId, clockSeconds(this.session.island.clock), TILE),
    });
  }

  /** Nearest interactable within range becomes the highlighted target (02 §7). */
  private updateTarget(): InteractPrompt | null {
    const p = this.session.player;
    const found: { best: Target | null; dist: number } = { best: null, dist: STRUCTURE_INTERACT_RANGE };
    const consider = (id: string, kind: Target['kind'], name: string, position: Vec2, range: number): void => {
      const dist = Math.hypot(position.x - p.position.x, position.y - p.position.y);
      if (dist < Math.min(found.dist, range)) {
        found.dist = dist;
        found.best = { id, kind, name, position };
      }
    };
    for (const n of this.nodes) consider(n.id, 'node', n.name, tileCenter(n.tile.tx, n.tile.ty), BALANCE.interaction.rangeUnits);
    for (const s of Object.values(this.session.island.structures)) {
      const info = STRUCTURE_BY_ID[s.structureId as StructureId];
      if (!info || (!info.functions.includes('storage') && !info.functions.includes('crafting_station') && !info.functions.includes('cooking') && !info.functions.includes('travel'))) continue;
      consider(s.id, 'structure', info.name, footprintCenter(s.tile, info.footprint, s.rotation), STRUCTURE_INTERACT_RANGE);
    }
    for (const w of this.waystones) consider(w.id, 'waystone', 'Waystone', w.stand, WAYSTONE_RANGE);
    for (const poi of this.island.metadata.pois) {
      if (poi.poiId !== 'boss_lair' && poi.poiId !== 'final_gate') continue;
      consider(poi.id, 'poi', POI_BY_ID[poi.poiId].name, tileCenter(poi.interactTile.tx, poi.interactTile.ty), poi.poiId === 'final_gate' ? BOSS_RULES.gateDeliveryRangeUnits : STRUCTURE_INTERACT_RANGE);
    }
    for (const c of Object.values(this.session.island.deathCaches)) if (!c.recovered) consider(c.id, 'cache', 'Dropped supplies', c.position, STRUCTURE_INTERACT_RANGE);
    const t = found.best;
    this.target = t;
    this.highlight.clear();
    if (!t) return null;
    if (t.kind === 'waystone') {
      const text = waystonePromptText(t.id, p.checkpoint);
      if (!text) {
        // already the active checkpoint: nothing to offer
        this.target = null;
        return null;
      }
      this.highlight.lineStyle(2, 0xd9b96c, 0.55 + 0.25 * Math.sin(this.time.now / 180));
      this.highlight.strokeEllipse(t.position.x, t.position.y + TILE * 0.35, TILE * 1.1, TILE * 0.55);
      return { targetId: t.id, name: text, blocked: null, tool: null };
    }
    if (t.kind === 'poi' && this.island.metadata.pois.find((q) => q.id === t.id)?.poiId === 'final_gate') {
      const gate = this.bossState.bossWorld?.gate ?? null;
      const prompt = gatePrompt(gate, gate ? relicToDeliver(p.inventory, this.activeHotbar, gate) : null);
      this.highlight.lineStyle(2, prompt.blocked ? 0x8299a3 : 0xd9b96c, 0.55 + 0.25 * Math.sin(this.time.now / 180));
      this.highlight.strokeEllipse(t.position.x, t.position.y + TILE * 0.35, TILE * 1.1, TILE * 0.55);
      return { targetId: t.id, name: prompt.name, blocked: prompt.blocked, tool: null };
    }
    let blocked: string | null = null;
    let tool: string | null = null;
    let verb = 'Open';
    if (t.kind === 'structure' && STRUCTURE_BY_ID[this.session.island.structures[t.id]?.structureId as StructureId]?.functions.includes('travel')) verb = 'Sail from';
    if (t.kind === 'node') {
      verb = 'Gather';
      const node = this.session.island.nodes[t.id];
      const info = node ? content.node(node.nodeId) : undefined;
      const check = node && info ? checkHarvest(p.position, node, info, p.inventory, (id) => content.item(id)) : null;
      if (check?.toolSlot !== null && check?.toolSlot !== undefined) tool = itemName(p.inventory.slots[check.toolSlot]?.itemId);
      if (check && !check.ok && check.reason) blocked = check.reason === 'MISSING_TOOL' ? missingToolText(info?.requiredTool ?? null, p.inventory, (id) => content.item(id)) : rejectText(check.reason);
    } else if (t.kind === 'cache') verb = 'Recover';
    else if (t.kind === 'poi') verb = 'Examine';
    const pulse = 0.55 + 0.25 * Math.sin(this.time.now / 180);
    this.highlight.lineStyle(2, blocked ? 0x8299a3 : 0xd9b96c, pulse);
    this.highlight.strokeEllipse(t.position.x, t.position.y + TILE * 0.35, TILE * 1.1, TILE * 0.55);
    return { targetId: t.id, name: `${verb} ${t.name}`, blocked, tool };
  }

  private structureInReach(id: string): boolean {
    const s = this.session.island.structures[id];
    const info = s ? STRUCTURE_BY_ID[s.structureId as StructureId] : undefined;
    if (!s || !info) return false;
    const c = footprintCenter(s.tile, info.footprint, s.rotation);
    const p = this.session.player.position;
    return Math.hypot(c.x - p.x, c.y - p.y) <= STRUCTURE_INTERACT_RANGE;
  }

  /** Depleted nodes swap to their depleted master (03 §8 damaged/depleted states). */
  private refreshNodeVisual(id: string): void {
    const view = this.nodeById.get(id);
    const state = this.session.island.nodes[id];
    if (!view || !state) return;
    const depleted = state.harvestsRemaining <= 0;
    if (depleted === view.depleted) return;
    view.depleted = depleted;
    view.sprite.setTexture(this.nodeTexture(view.nodeId, depleted)).setOrigin(0.5, 1).setRotation(0);
  }

  /** Resource wobble on impact; static under reduced motion. */
  private wobble(view: NodeView, time: number, degrees = 6): void {
    if (this.reduced || time < view.wobbleUntil) return;
    const duration = 60;
    view.wobbleUntil = time + duration * 6;
    this.tweens.add({ targets: view.sprite, angle: { from: -degrees, to: degrees }, duration, yoyo: true, repeat: 2, onComplete: () => view.sprite.setAngle(0) });
  }

  private floatText(at: Vec2, text: string, color: string): void {
    const t = this.add
      .text(at.x, at.y - TILE, text, { fontFamily: 'system-ui, sans-serif', fontSize: '13px', color, stroke: '#20232b', strokeThickness: 3 })
      .setOrigin(0.5, 1)
      .setDepth(200000);
    if (this.reduced) {
      this.tweens.add({ targets: t, y: at.y - TILE, alpha: 0, duration: 1100, ease: 'Quad.easeOut', onComplete: () => t.destroy() });
      return;
    }
    // pickup pop: scale in, then drift up and fade
    t.setScale(0.6);
    this.tweens.add({ targets: t, scale: 1, duration: 160, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, y: at.y - TILE * 2, alpha: 0, duration: 1100, ease: 'Quad.easeOut', onComplete: () => t.destroy() });
  }

  // ---- HUD + persistence ---------------------------------------------------

  private publishHud(): void {
    const prompt = this.updateTarget();
    const p = this.session.player;
    const sim = this.session.island;
    const now = sim.worldSeconds;
    const g = p.gather;
    const gatherProgress = g ? Math.min(1, (now - g.startedAt) / Math.max(0.001, g.endsAt - g.startedAt)) : null;
    const total = this.discovery.cellsWide * this.discovery.cellsHigh;
    let discovered = 0;
    for (let cy = 0; cy < this.discovery.cellsHigh; cy += 1) for (let cx = 0; cx < this.discovery.cellsWide; cx += 1) if (isCellDiscovered(this.discovery, cx, cy)) discovered += 1;
    const phase = phaseOf(sim.clock);
    const light = Math.max(ambientLight(sim.clock), lightAt(sim, content, p.position));
    const recipes: RecipeView[] = this.session.recipes().map((r) => ({ recipeId: r.recipe.id as RecipeId, unlocked: r.unlocked, stationAvailable: r.stationAvailable, craftable: r.craftable, missing: r.missing }));
    const dock = dockInReach(sim, content, p.position);
    const options = travelOptions(this.session.islandPlan, this.session.knownIslandIds, this.islandId);
    const travel = dock ? { dockEntityId: dock.id, destinations: options.destinations, unchartedCount: options.unchartedCount } : null;
    const skills: SkillView[] = CHARACTER_BY_ID[p.characterId as CharacterId].skillNodeIds.map((id) => ({ skillNodeId: id, unlocked: p.unlockedSkillIds.includes(id), affordable: p.skillPoints >= SKILL_NODE_BY_ID[id].cost }));
    const party: PartyMember[] = Object.values(sim.players).filter((o) => o.id !== p.id).map((o) => ({ playerId: o.id, displayName: o.displayName, characterId: o.characterId, lifeState: o.lifeState, health: o.vitals.health, online: true }));
    const render = JSON.stringify(this.bosses.summary());
    if (this.game.canvas.dataset.bossRender !== render) this.game.canvas.dataset.bossRender = render;
    const bars = bossBars(this.bossState.bosses, p.position);
    const barsSig = barsSignature(bars);
    if (barsSig !== this.barsSig) {
      this.barsSig = barsSig;
      this.barsCache = bars;
    }
    const storageStructure = this.openStorageId ? sim.structures[this.openStorageId] : undefined;
    const storage = storageStructure?.storage
      ? { structureEntityId: storageStructure.id, name: STRUCTURE_BY_ID[storageStructure.structureId as StructureId]?.name ?? 'Storage', slots: storageStructure.storage }
      : null;
    this.runtime.hud.set((h) => ({
      ...h,
      position: p.position,
      tile: { tx: worldToTile(p.position.x), ty: worldToTile(p.position.y) },
      facing: p.facing,
      anim: this.anim,
      vitals: p.vitals,
      discovered: total === 0 ? 0 : discovered / total,
      fps: Math.round(this.game.loop.actualFps),
      prompt: this.placing ? null : prompt,
      inventory: p.inventory,
      equipment: p.equipment,
      activeHotbar: this.activeHotbar,
      gatherProgress,
      statuses: statusChips(p, now),
      clockText: formatClock(sim.clock),
      phase,
      light,
      duskCountdown: phase === 'dusk' ? Math.ceil(secondsUntilNight(sim.clock)) : null,
      respawnIn: p.lifeState === 'dead' ? Math.max(0, Math.ceil((p.respawnAt ?? now) - now)) : null,
      abilityCooldown: Math.max(0, p.abilityReadyAt - now),
      skillPoints: p.skillPoints,
      recipes,
      stations: [...this.session.stations()],
      storage,
      placing: this.placingView,
      travel,
      skills,
      unlockedSkillIds: p.unlockedSkillIds,
      characterId: p.characterId,
      islandId: this.islandId,
      campfireOffer: this.offerCampfire(),
      atCheckpoint: this.atUnpackSpot(),
      bossBars: this.barsCache,
      bossFight: p.lifeState === 'alive' && bossMusicActive(this.bossState.bosses, p.position),
      respawnText: respawnDescription(p.checkpoint, this.islandId, (id) => this.islandName(id)),
      party: this.session.kind === 'online' ? h.party.length > 0 ? h.party.map((m) => ({ ...m, ...(party.find((x) => x.playerId === m.playerId) ?? {}) })) : party : party,
    }));
  }

  private markDirty(): void {
    if (this.dirtyAt === null) this.dirtyAt = this.time.now;
  }

  private maybeAutosave(time: number): void {
    if (this.session.kind !== 'local') return;
    const due = (this.dirtyAt !== null && time - this.dirtyAt >= AUTOSAVE_DEBOUNCE_MS) || time - this.lastSaveAt >= AUTOSAVE_INTERVAL_MS;
    if (!due) return;
    this.dirtyAt = null;
    this.lastSaveAt = time;
    void this.session.save();
  }

  private offerCampfire(): CampfireOffer | null {
    const p = this.session.player;
    const camps = Object.values(this.session.island.structures)
      .filter((s) => STRUCTURE_BY_ID[s.structureId as StructureId]?.functions.includes('camp_anchor'))
      .map((s) => ({ id: s.id, ownerPlayerId: s.ownerPlayerId, center: footprintCenter(s.tile, STRUCTURE_BY_ID[s.structureId as StructureId].footprint, s.rotation) }));
    return campfireOffer(camps, p, p.checkpoint, STRUCTURE_INTERACT_RANGE, CHECKPOINT_ACTIVATION_RANGE_UNITS);
  }

  /** Within the satchel unpack range of a waystone, one of your campfires or the island spawn (the server makes the real check). */
  private atUnpackSpot(): boolean {
    if (this.session.kind !== 'online') return false;
    const p = this.session.player;
    const places: Vec2[] = [tileCenter(this.island.metadata.spawnTile.tx, this.island.metadata.spawnTile.ty), ...this.waystones.map((w) => w.stand)];
    for (const s of Object.values(this.session.island.structures)) {
      const info = STRUCTURE_BY_ID[s.structureId as StructureId];
      if (s.ownerPlayerId === p.id && info?.functions.includes('camp_anchor')) places.push(footprintCenter(s.tile, info.footprint, s.rotation));
    }
    return inUnpackRange(p.position, places, SATCHEL_UNPACK_RANGE_UNITS);
  }

  private islandName(islandId: string): string {
    return templateNameFor(this.session.islandPlan, islandId, this.island.metadata.templateId);
  }

  private templateFor(islandId: string): IslandTemplateId {
    return this.session.islandPlan.find((p) => p.islandId === islandId)?.templateId ?? this.island.metadata.templateId;
  }

  private nameOf(playerId: string): string {
    return this.session.island.players[playerId]?.displayName ?? 'A castaway';
  }
}

const bossLabel = (bossId: string): string => (bossId in BOSS_BY_ID ? BOSS_BY_ID[bossId as BossId].name : bossId);

function itemName(itemId: string | undefined): string {
  return itemId && itemId in ITEM_BY_ID ? ITEM_BY_ID[itemId as ItemId].name : 'Unknown item';
}

function enemyName(enemyId: string): string {
  return enemyId in ENEMY_BY_ID ? ENEMY_BY_ID[enemyId as keyof typeof ENEMY_BY_ID].name : enemyId;
}

export const CHUNK_TILES = WORLD_GRID.chunkSizeTiles;
