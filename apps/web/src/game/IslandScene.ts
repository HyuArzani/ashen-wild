import Phaser from 'phaser';
import {
  ATTACK_ARC_RADIANS,
  ATTACK_RANGE_UNITS,
  BALANCE,
  PLACEMENT_RANGE_UNITS,
  STRUCTURE_INTERACT_RANGE,
  WORLD_GRID,
  ambientLight,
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
import { CHARACTER_BY_ID, ENEMY_BY_ID, ISLAND_TEMPLATE_BY_ID, ITEM_BY_ID, MILESTONE_BY_ID, POI_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, SKILL_NODE_BY_ID, STRUCTURE_BY_ID, type CharacterId, type IslandTemplateId, type ItemId, type RecipeId, type ResourceNodeId, type SkillNodeId, type StructureId } from '@ashen/game-data';
import { ISLAND_PLAN, catalogueContent as content } from '@ashen/protocol';
import { cellKey, createMapDiscovery, isCellDiscovered, revealAround, type GeneratedIsland } from '@ashen/worldgen';
import type { ActionName, GameRuntime, InteractPrompt, PartyMember, PlacingView, PlayerAnim, RecipeView, SkillView } from './runtime';
import type { GameSession } from './session';
import { CHARACTER_ACCENT, ENEMY_TEX, STRUCTURE_TEX, TEX, TEX_CACHE, TEX_LIGHT, TILE, makeEntityTextures, makeNodeTextures, makePlayerTexture, makeTerrainTexture, playerTextureKey } from './textures';

export interface IslandSceneData {
  runtime: GameRuntime;
  session: GameSession;
}

/** ASSUMPTION: reveal and vision radius in tiles; tune with camera zoom. */
const VISION_TILES = 10;
const HUD_INTERVAL_MS = 100;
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
  INSUFFICIENT_SKILL_POINTS: 'Not enough skill points',
  BUSY: 'Busy',
};

const rejectText = (reason: string): string => (reason in REJECT_TEXT ? REJECT_TEXT[reason as SimRejectReason] : reason);

interface NodeView {
  id: string;
  nodeId: ResourceNodeId;
  tile: TileCoord;
  name: string;
  sprite: Phaser.GameObjects.Image;
}

interface EnemyView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  bar: Phaser.GameObjects.Graphics;
  telegraph: Phaser.GameObjects.Graphics;
  hitUntil: number;
}

interface StructureView {
  sprite: Phaser.GameObjects.Image;
  light: Phaser.GameObjects.Image | null;
}

interface Target {
  id: string;
  kind: 'node' | 'structure' | 'cache';
  name: string;
  position: Vec2;
}

interface PlayerView {
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
}

interface Placing {
  structureId: StructureId;
  rotation: Rotation;
}

/** Transient animation states and how long they hold before returning to idle/walk. */
const ANIM_HOLD_MS: Partial<Record<PlayerAnim, number>> = {
  attack: 260,
  dodge: 320,
  gather: 600,
  ability: 500,
  hit: 200,
  respawn: 800,
};

const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];

/**
 * Renders one island and drives a local, single-player simulation built from
 * the same pure rules the server will run (M6). Nothing here decides
 * gameplay outcomes: every intent becomes a command, every change an event.
 */
export class IslandScene extends Phaser.Scene {
  private runtime!: GameRuntime;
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
    this.playerViews = new Map();
    this.target = null;
    this.placing = null;
    this.placingView = null;
    this.openStorageId = null;
    this.anim = 'idle';
    this.lastCell = '';
    this.visible = new Set();
  }

  create(): void {
    makeTerrainTexture(this);
    makePlayerTexture(this, 0xd9b96c);
    for (const id of Object.keys(CHARACTER_BY_ID)) makePlayerTexture(this, CHARACTER_ACCENT[id] ?? 0xd9b96c, playerTextureKey(id));
    makeNodeTextures(this);
    makeEntityTextures(this);

    const { terrain, metadata } = this.island;
    const rows: number[][] = [];
    for (let y = 0; y < terrain.heightTiles; y += 1) {
      rows.push(Array.from(terrain.tiles.subarray(y * terrain.widthTiles, (y + 1) * terrain.widthTiles)));
    }
    const map = this.make.tilemap({ data: rows, tileWidth: TILE, tileHeight: TILE });
    const tileset = map.addTilesetImage(TEX.terrain, TEX.terrain, TILE, TILE, 0, 0);
    if (!tileset) throw new Error('terrain tileset missing');
    map.createLayer(0, tileset, 0, 0)?.setDepth(0);

    this.placeProps();
    this.highlight = this.add.graphics().setDepth(1);
    this.ghost = this.add.graphics().setDepth(2);

    const pos = this.session.player.position;
    const shadow = this.add.image(0, 20, TEX.playerShadow);
    this.playerSprite = this.add.image(0, -8, playerTextureKey(this.session.player.characterId));
    this.facingArrow = this.add.triangle(0, 22, 0, 0, 10, 5, 0, 10, 0xd9b96c, 0.9).setOrigin(0.5, 0.5);
    this.swing = this.add.graphics();
    this.player = this.add.container(pos.x, pos.y, [shadow, this.facingArrow, this.playerSprite, this.swing]);
    this.player.setDepth(pos.y);
    for (const s of Object.values(this.session.island.structures)) this.addStructureView(s);
    for (const c of Object.values(this.session.island.deathCaches)) this.addCacheView(c.id, c.position);

    this.fog = this.add.graphics().setDepth(100000);
    this.discovery = this.session.getDiscovery?.(metadata.islandId) ?? createMapDiscovery(metadata.islandId, { widthTiles: terrain.widthTiles, heightTiles: terrain.heightTiles });
    this.reveal();

    const cam = this.cameras.main;
    cam.setBounds(0, 0, terrain.widthTiles * TILE, terrain.heightTiles * TILE);
    cam.startFollow(this.player, true, 0.12, 0.12);
    this.applyZoom();
    this.scale.on('resize', this.applyZoom, this);

    this.setupKeyboard();
    this.runtime.hud.set((h) => ({ ...h, ready: true, islandName: ISLAND_TEMPLATE_BY_ID[metadata.templateId].name, seed: this.session.seed, islandId: this.islandId, characterId: this.session.player.characterId }));
    const onHide = (): void => void this.session.save();
    window.addEventListener('pagehide', onHide);
    this.events.once('shutdown', () => {
      this.scale.off('resize', this.applyZoom, this);
      window.removeEventListener('pagehide', onHide);
      void this.session.save();
    });
    this.lastSaveAt = this.time.now;
    this.dirtyAt = null;
  }

  private placeProps(): void {
    const { metadata, resources } = this.island;
    for (const r of resources) {
      const def = RESOURCE_NODE_BY_ID[r.nodeId];
      const c = tileCenter(r.tile.tx, r.tile.ty);
      const sprite = this.add.image(c.x, c.y + TILE * 0.4, TEX.node(r.nodeId)).setOrigin(0.5, 1).setDepth(c.y + TILE * 0.4);
      const view: NodeView = { id: r.id, nodeId: r.nodeId, tile: r.tile, name: def.name, sprite };
      this.nodes.push(view);
      this.nodeById.set(r.id, view);
      this.refreshNodeVisual(r.id);
    }
    for (const d of metadata.dockTiles) {
      const c = tileCenter(d.tx, d.ty);
      this.add.image(c.x, c.y, TEX.dock).setDepth(c.y - TILE);
    }
    for (const p of metadata.pois) {
      const c = tileCenter(p.interactTile.tx, p.interactTile.ty);
      this.add.image(c.x, c.y - TILE, TEX.poi).setDepth(c.y);
      this.add
        .text(c.x, c.y + 6, POI_BY_ID[p.poiId].name, { fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#e7ddc5', stroke: '#20232b', strokeThickness: 3 })
        .setOrigin(0.5, 0)
        .setDepth(c.y + 1);
    }
  }

  private setupKeyboard(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = {
      up: kb.addKey(K.UP),
      down: kb.addKey(K.DOWN),
      left: kb.addKey(K.LEFT),
      right: kb.addKey(K.RIGHT),
      w: kb.addKey(K.W),
      a: kb.addKey(K.A),
      s: kb.addKey(K.S),
      d: kb.addKey(K.D),
    };
    const bind = (code: number, action: ActionName): void => {
      const key = kb.addKey(code);
      key.on('down', () => this.runtime.press(action));
      key.on('up', () => this.runtime.release(action));
    };
    bind(K.J, 'attack');
    bind(K.SPACE, 'dodge');
    bind(K.E, 'interact');
    bind(K.Q, 'ability');
    bind(K.C, 'craft');
    kb.addKey(K.M).on('down', () => this.runtime.toggleMap());
    kb.addKey(K.I).on('down', () => this.runtime.toggleInventory());
    kb.addKey(K.K).on('down', () => this.runtime.toggleSkills());
    kb.addKey(K.F).on('down', () => this.runtime.submit({ type: 'item:use', hotbarSlot: this.activeHotbar }));
    kb.addKey(K.R).on('down', () => this.runtime.submit({ type: 'place:rotate' }));
    kb.addKey(K.ENTER).on('down', () => this.runtime.submit({ type: 'place:confirm' }));
    [K.ONE, K.TWO, K.THREE, K.FOUR, K.FIVE].forEach((code, i) => kb.addKey(code).on('down', () => this.selectHotbar(i)));
    // keep browser shortcuts working; only capture what the game uses
    kb.addCapture([K.UP, K.DOWN, K.LEFT, K.RIGHT, K.SPACE]);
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
    const blocked = modal.mapOpen || modal.settingsOpen || modal.inventoryOpen || modal.craftingOpen || modal.storageOpen || modal.skillsOpen || modal.travelOpen;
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
    this.renderPlayer(time);
    this.renderEnemies(time);
    this.renderParty(time);
    this.renderPlacement();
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
    this.maybeAutosave(time);
  }

  private consumeActions(blocked: boolean, time: number): void {
    const presses = this.runtime.input.presses;
    const fire = (action: ActionName): boolean => {
      const changed = presses[action] !== this.seenPresses[action];
      this.seenPresses[action] = presses[action];
      return changed && !blocked;
    };
    if (fire('map')) this.runtime.toggleMap();
    if (fire('inventory')) this.runtime.toggleInventory();
    if (fire('craft')) this.runtime.toggleCrafting();
    if (fire('attack')) this.tryAttack(time);
    if (fire('dodge')) this.tryDodge(time);
    if (fire('ability')) this.tryAbility(time);
    if (fire('interact')) this.tryInteract(time);
  }

  private setAnim(anim: PlayerAnim, time: number): void {
    if (this.anim === 'death' && anim !== 'respawn') return;
    this.anim = anim;
    this.animUntil = time + (ANIM_HOLD_MS[anim] ?? 0);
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
    for (const e of events) this.handleEvent(e, time);
  }

  private handleEvent(e: SimEvent, time: number): void {
    const reduced = this.runtime.settings.get().reducedMotion;
    switch (e.type) {
      case 'player:damaged':
        this.setAnim('hit', time);
        if (e.playerId !== this.session.playerId) break;
        this.floatText(this.session.player.position, `-${e.amount}`, '#ff6b5a');
        if (!reduced) this.cameras.main.shake(120, 0.004);
        break;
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
          this.wobble(view);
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
        if (v) v.hitUntil = time + 120;
        if (en) this.floatText(en.position, `-${e.amount}`, '#e7ddc5');
        break;
      }
      case 'enemy:died': {
        const en = this.session.island.enemies[e.enemyEntityId];
        this.runtime.toast(`${e.byPlayerId === this.session.playerId ? 'Defeated' : `${this.nameOf(e.byPlayerId ?? '')} defeated`} ${en ? enemyName(en.enemyId) : 'enemy'}`, 'info');
        this.markDirty();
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
        const en = this.session.island.enemies[e.enemyEntityId];
        if (en && !reduced) this.tweens.add({ targets: this.enemyViews.get(e.enemyEntityId)?.sprite ?? [], scaleX: 1.12, scaleY: 0.92, duration: 90, yoyo: true });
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
      case 'command:rejected':
        if (e.playerId === this.session.playerId) this.runtime.toast(rejectText(e.reason), 'warn');
        break;
      default:
        break;
    }
  }

  // ---- rendering -----------------------------------------------------------

  private drawSwing(facing: Facing): void {
    const dir = facingVector(facing);
    const a = Math.atan2(dir.y, dir.x);
    this.swing.clear();
    this.swing.lineStyle(3, 0xe7ddc5, 0.9);
    this.swing.beginPath();
    this.swing.arc(0, 0, ATTACK_RANGE_UNITS * 0.8, a - ATTACK_ARC_RADIANS / 2, a + ATTACK_ARC_RADIANS / 2, false);
    this.swing.strokePath();
    this.tweens.add({ targets: this.swing, alpha: { from: 1, to: 0 }, duration: 180, onComplete: () => this.swing.clear().setAlpha(1) });
  }

  /** Placeholder animation: each state has a distinct, readable motion (03 §7). */
  private renderPlayer(time: number): void {
    const reduced = this.runtime.settings.get().reducedMotion;
    const p = this.session.player;
    this.player.setPosition(p.position.x, p.position.y).setDepth(p.position.y);
    const dir = facingVector(p.facing);
    this.facingArrow.setPosition(dir.x * 18, 20 + dir.y * 6).setRotation(Math.atan2(dir.y, dir.x));
    const held = Math.max(0, this.animUntil - time);
    let bob = 0;
    let scaleX = 1;
    let scaleY = 1;
    let alpha = 1;
    let tint = 0xffffff;
    switch (this.anim) {
      case 'idle':
        bob = reduced ? 0 : Math.sin(time / 420) * 1.2;
        break;
      case 'walk':
        bob = reduced ? 0 : Math.abs(Math.sin(time / 110)) * -3;
        break;
      case 'attack':
        scaleX = 1.15;
        scaleY = 0.9;
        tint = 0xd9b96c;
        break;
      case 'dodge':
        scaleX = 0.75;
        scaleY = 1.2;
        alpha = 0.6;
        break;
      case 'gather':
        bob = reduced ? 3 : 3 + Math.sin(time / 120) * 2;
        scaleY = 0.9;
        break;
      case 'ability':
        tint = 0x8299a3;
        scaleX = scaleY = 1.1;
        break;
      case 'hit':
        tint = 0xff6b5a;
        break;
      case 'death':
        this.playerSprite.setRotation(Math.PI / 2);
        alpha = 0.7;
        break;
      case 'respawn':
        alpha = held / (ANIM_HOLD_MS.respawn ?? 1) < 0.5 ? 1 : 0.4;
        break;
      default:
        break;
    }
    if (this.anim !== 'death') this.playerSprite.setRotation(0);
    if (time < p.invulnerableUntil * 1000 && this.anim !== 'dodge') alpha = Math.min(alpha, 0.8);
    this.playerSprite.setPosition(0, -8 + bob).setScale(scaleX, scaleY).setAlpha(alpha).setTint(tint);
  }

  /** Other party members: same placeholder with their character tint and a name tag. */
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
      view.container.setPosition(p.position.x, p.position.y).setDepth(p.position.y);
      const dir = facingVector(p.facing);
      view.sprite.setFlipX(dir.x < 0);
      const dead = p.lifeState !== 'alive';
      view.sprite.setRotation(dead ? Math.PI / 2 : 0).setAlpha(dead ? 0.6 : 1);
      const bob = p.gather ? 3 + Math.sin(time / 120) * 2 : 0;
      view.sprite.setPosition(0, -8 + bob);
    }
  }

  private addPlayerView(p: SimPlayer): PlayerView {
    const shadow = this.add.image(0, 20, TEX.playerShadow);
    const sprite = this.add.image(0, -8, playerTextureKey(p.characterId));
    const label = this.add.text(0, -40, p.displayName, { fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#e7ddc5', stroke: '#20232b', strokeThickness: 3 }).setOrigin(0.5, 1);
    const container = this.add.container(p.position.x, p.position.y, [shadow, sprite, label]).setDepth(p.position.y);
    const view = { container, sprite, label };
    this.playerViews.set(p.id, view);
    return view;
  }

  private renderEnemies(time: number): void {
    const enemies = this.session.island.enemies;
    for (const [id, view] of this.enemyViews) {
      if (!enemies[id]) {
        view.container.destroy();
        this.enemyViews.delete(id);
      }
    }
    for (const e of Object.values(enemies)) {
      let view = this.enemyViews.get(e.id);
      if (!view) view = this.addEnemyView(e);
      const info = ENEMY_BY_ID[e.enemyId as keyof typeof ENEMY_BY_ID];
      const visible = e.ai !== 'dead';
      view.container.setVisible(visible);
      if (!visible) continue;
      view.container.setPosition(e.position.x, e.position.y).setDepth(e.position.y);
      view.sprite.setFlipX(e.facing === 'w' || e.facing === 'nw' || e.facing === 'sw');
      view.sprite.setTint(time < view.hitUntil ? 0xff6b5a : e.ai === 'return' ? 0x8299a3 : 0xffffff);
      view.bar.clear();
      if (info && e.health < info.health) {
        const w = 36;
        view.bar.fillStyle(0x20232b, 0.8).fillRect(-w / 2, -view.sprite.height - 10, w, 5);
        view.bar.fillStyle(0xff6b5a, 1).fillRect(-w / 2, -view.sprite.height - 10, w * Math.max(0, e.health / info.health), 5);
      }
      view.telegraph.clear();
      if (e.ai === 'telegraph' || e.ai === 'attack') this.drawTelegraph(view.telegraph, e, time);
    }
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
    const key = ENEMY_TEX[e.enemyId] ?? ENEMY_TEX.gloam_mite ?? 'enemy_gloam_mite';
    const telegraph = this.add.graphics();
    const shadow = this.add.image(0, 10, TEX.playerShadow).setAlpha(0.5);
    const sprite = this.add.image(0, -6, key).setOrigin(0.5, 0.8);
    const bar = this.add.graphics();
    const container = this.add.container(e.position.x, e.position.y, [telegraph, shadow, sprite, bar]).setDepth(e.position.y);
    const view: EnemyView = { container, sprite, bar, telegraph, hitUntil: 0 };
    this.enemyViews.set(e.id, view);
    return view;
  }

  private addStructureView(s: StructureState): void {
    if (this.structureViews.has(s.id)) return;
    const info = STRUCTURE_BY_ID[s.structureId as StructureId];
    if (!info) return;
    const c = footprintCenter(s.tile, info.footprint, s.rotation);
    const key = STRUCTURE_TEX[s.structureId] ?? 'structure_campfire';
    const sprite = this.add.image(c.x, c.y + TILE * 0.5, key).setOrigin(0.5, 1).setDepth(c.y + TILE * 0.5);
    let light: Phaser.GameObjects.Image | null = null;
    if (info.lightRadiusUnits) {
      light = this.add.image(c.x, c.y, TEX_LIGHT).setBlendMode(Phaser.BlendModes.ADD).setDepth(99999);
      light.setDisplaySize(info.lightRadiusUnits * 2, info.lightRadiusUnits * 2);
    }
    this.structureViews.set(s.id, { sprite, light });
    this.publishMap();
  }

  private addCacheView(id: string, position: Vec2): void {
    if (this.cacheViews.has(id)) return;
    const img = this.add.image(position.x, position.y + 8, TEX_CACHE).setOrigin(0.5, 1).setDepth(position.y + 8);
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
    const { terrain, metadata } = this.island;
    const d = this.discovery;
    const discoveredAt = (t: TileCoord): boolean => isCellDiscovered(d, Math.floor(t.tx / d.cellSizeTiles), Math.floor(t.ty / d.cellSizeTiles));
    const pos = this.session.player.position;
    const camp = Object.values(this.session.island.structures).find((s) => STRUCTURE_BY_ID[s.structureId as StructureId]?.functions.includes('camp_anchor'));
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
      pois: metadata.pois.map((p) => ({ poiId: p.poiId, name: POI_BY_ID[p.poiId].name, tile: p.interactTile, discovered: discoveredAt(p.interactTile) })),
      revealedNodes,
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
    for (const c of Object.values(this.session.island.deathCaches)) if (!c.recovered) consider(c.id, 'cache', 'Dropped supplies', c.position, STRUCTURE_INTERACT_RANGE);
    const t = found.best;
    this.target = t;
    this.highlight.clear();
    if (!t) return null;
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
      if (check && !check.ok && check.reason) blocked = check.reason === 'MISSING_TOOL' ? `Needs ${check.requires ?? 'a tool'}` : rejectText(check.reason);
    } else if (t.kind === 'cache') verb = 'Recover';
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

  /** Depleted nodes stay visible but read as spent (03 §8 damaged/depleted states). */
  private refreshNodeVisual(id: string): void {
    const view = this.nodeById.get(id);
    const state = this.session.island.nodes[id];
    if (!view || !state) return;
    if (state.harvestsRemaining <= 0) view.sprite.setAlpha(0.4).setTint(0x8a8a8a).setScale(0.85);
    else view.sprite.setAlpha(1).clearTint().setScale(1);
  }

  private wobble(view: NodeView): void {
    if (this.runtime.settings.get().reducedMotion) return;
    this.tweens.add({ targets: view.sprite, angle: { from: -6, to: 6 }, duration: 70, yoyo: true, repeat: 2, onComplete: () => view.sprite.setAngle(0) });
  }

  private floatText(at: Vec2, text: string, color: string): void {
    const t = this.add
      .text(at.x, at.y - TILE, text, { fontFamily: 'system-ui, sans-serif', fontSize: '13px', color, stroke: '#20232b', strokeThickness: 3 })
      .setOrigin(0.5, 1)
      .setDepth(200000);
    const reduced = this.runtime.settings.get().reducedMotion;
    this.tweens.add({ targets: t, y: at.y - TILE * (reduced ? 1 : 2), alpha: 0, duration: 1100, ease: 'Quad.easeOut', onComplete: () => t.destroy() });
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
    const travel = dock ? { dockEntityId: dock.id, destinations: this.session.knownIslandIds.filter((id) => id !== this.islandId).map((id) => ({ islandId: id, name: ISLAND_TEMPLATE_BY_ID[this.templateFor(id)].name })) } : null;
    const skills: SkillView[] = CHARACTER_BY_ID[p.characterId as CharacterId].skillNodeIds.map((id) => ({ skillNodeId: id, unlocked: p.unlockedSkillIds.includes(id), affordable: p.skillPoints >= SKILL_NODE_BY_ID[id].cost }));
    const party: PartyMember[] = Object.values(sim.players).filter((o) => o.id !== p.id).map((o) => ({ playerId: o.id, displayName: o.displayName, characterId: o.characterId, lifeState: o.lifeState, health: o.vitals.health, online: true }));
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
      activeHotbar: this.activeHotbar,
      gatherProgress,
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

  private templateFor(islandId: string): IslandTemplateId {
    return (ISLAND_PLAN.find((p) => p.islandId === islandId)?.templateId ?? this.island.metadata.templateId);
  }

  private nameOf(playerId: string): string {
    return this.session.island.players[playerId]?.displayName ?? 'A castaway';
  }
}

function itemName(itemId: string | undefined): string {
  return itemId && itemId in ITEM_BY_ID ? ITEM_BY_ID[itemId as ItemId].name : 'Unknown item';
}

function enemyName(enemyId: string): string {
  return enemyId in ENEMY_BY_ID ? ENEMY_BY_ID[enemyId as keyof typeof ENEMY_BY_ID].name : enemyId;
}

export const CHUNK_TILES = WORLD_GRID.chunkSizeTiles;
