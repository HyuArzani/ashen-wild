import type { DayPhase, Equipment, Facing, Inventory, InventorySlot, MapDiscovery, MoveTarget, Rotation, SimEvent, TileCoord, Vec2, Vitals } from '@ashen/game-core';
import { pushToast } from './toastQueue';
import type { HazardId, IslandBiome, RecipeId, SkillNodeId, StructureId } from '@ashen/game-data';
import type { PoiId, ResourceNodeId } from '@ashen/game-data';
import type { PackSource } from '@ashen/protocol';
import type { CampfireOffer, MapCheckpoint } from './checkpoint';
import { NO_SATCHEL, type SatchelState } from './satchel';
import type { StatusChip } from './status';
import type { BossBarModel } from './boss/bossView';
import type { TravelDestination } from './travel';
import { createStore, type Store } from '../lib/store';
import { DEFAULT_SETTINGS, type Settings } from '../lib/settings';

/**
 * Bridge between React (menus, HUD, touch controls) and the Phaser scene.
 * React writes `input` and `settings`; the scene writes `hud` and `map` at a
 * coarse rate. No gameplay rules live here.
 */

export type ActionName = 'attack' | 'dodge' | 'interact' | 'ability' | 'map' | 'inventory' | 'craft';

export interface InputState {
  /** Desired movement in screen space, each axis -1..1; the scene normalizes it. */
  move: { x: number; y: number };
  /** Keyboard contribution kept separate so touch and keys can combine. */
  keyMove: { x: number; y: number };
  touchMove: { x: number; y: number };
  /** Incremented on each press; the scene consumes edges by comparing counts. */
  presses: Record<ActionName, number>;
  held: Record<ActionName, boolean>;
}

export type PlayerAnim = 'idle' | 'walk' | 'gather' | 'attack' | 'dodge' | 'hit' | 'death' | 'respawn' | 'ability';

export const PLAYER_ANIMS: readonly PlayerAnim[] = ['idle', 'walk', 'gather', 'attack', 'dodge', 'hit', 'death', 'respawn', 'ability'];

export interface HudState {
  ready: boolean;
  position: Vec2;
  tile: TileCoord;
  facing: Facing;
  anim: PlayerAnim;
  vitals: Vitals;
  islandName: string;
  /** Ground and ambience set of the island being shown (03 §4); audio keys its loop mix off it. */
  biome: IslandBiome;
  /** Status chips for the local player: poisoned / cold states and the ward / warmth timers. */
  statuses: StatusChip[];
  seed: number;
  /** 0..1 fraction of map cells discovered. */
  discovered: number;
  fps: number;
  /** Nearest interactable within range, for the contextual prompt. */
  prompt: InteractPrompt | null;
  inventory: Inventory;
  /** Equipped main hand and body stacks (the Leave dialog lets the player pack them). */
  equipment: Equipment;
  /** Selected hotbar slot index. */
  activeHotbar: number;
  /** Gather progress 0..1 while a harvest is in progress, else null. */
  gatherProgress: number | null;
  /** In-game clock text, phase and ambient light 0..1. */
  clockText: string;
  phase: DayPhase;
  light: number;
  /** Seconds until night during dusk, else null. */
  duskCountdown: number | null;
  /** Non-null while dead: seconds until respawn is allowed (0 = ready). */
  respawnIn: number | null;
  abilityCooldown: number;
  skillPoints: number;
  /** Recipes with their current craftability, refreshed at the HUD rate. */
  recipes: RecipeView[];
  /** Station ids in reach ('hand' always). */
  stations: string[];
  /** Storage contents of the structure the player opened, when in reach. */
  storage: { structureEntityId: string; name: string; slots: (Inventory['slots'][number])[] } | null;
  /** Ghost preview for the structure being placed. */
  placing: PlacingView | null;
  /** Raft dock in reach, the islands it can sail to, and how many more are not charted yet (never named). */
  travel: { dockEntityId: string; destinations: TravelDestination[]; unchartedCount: number } | null;
  /** Other players on this island (online). */
  party: PartyMember[];
  /** Skill nodes for the local character with their state. */
  skills: SkillView[];
  unlockedSkillIds: string[];
  characterId: string;
  islandId: string;
  /** Death screen: where the player wakes ("your waystone", "the shore", plus the island when it differs). */
  respawnText: string;
  /** Your campfire in reach, for the checkpoint button in the campfire panel. */
  campfireOffer: CampfireOffer | null;
  /** Within the satchel unpack range of a waystone, your campfire or the island spawn (the server still decides). */
  atCheckpoint: boolean;
  /** M14: boss bars for the fights whose arena the player stands in (Warden first, echoes last). */
  bossBars: BossBarModel[];
  /** M14: the player is in the arena of a boss in a fight (drives the boss music state). */
  bossFight: boolean;
}

export interface PartyMember {
  playerId: string;
  displayName: string;
  characterId: string;
  lifeState: string;
  health: number;
  online: boolean;
}

export interface SkillView {
  skillNodeId: SkillNodeId;
  unlocked: boolean;
  affordable: boolean;
}

export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting' | 'lost';

export interface ConnectionState {
  mode: 'local' | 'online';
  status: ConnectionStatus;
  joinCode: string | null;
  /** Round-trip time in ms when known. */
  pingMs: number | null;
  /** Unacknowledged commands queued for replay. */
  pending: number;
  message: string | null;
  /** True while another tab or device replaced this connection and the player may take the world back. */
  canTakeOver?: boolean;
}

export interface RecipeView {
  recipeId: RecipeId;
  unlocked: boolean;
  stationAvailable: boolean;
  craftable: boolean;
  missing: { itemId: string; quantity: number }[];
}

export interface PlacingView {
  structureId: StructureId;
  tile: TileCoord;
  rotation: Rotation;
  valid: boolean;
  reason: string | null;
}

export interface InteractPrompt {
  targetId: string;
  name: string;
  /** Null when the action is possible; otherwise why it is not (shown to the player). */
  blocked: string | null;
  /** Tool kind that will be used, if any. */
  tool: string | null;
}

/** Short feedback messages: pickups, rejections, tool breaks (02 §14). */
export interface Toast {
  id: number;
  text: string;
  kind: 'pickup' | 'info' | 'warn';
  /** Boss, relic and gate toasts: never pushed out of a full stack by ordinary ones. */
  priority?: boolean;
  /** Identical toasts collapse into one with a count. */
  count?: number;
}

/** Requests from React UI to the simulation, drained by the scene each frame. */
export type UiCommand =
  | { type: 'inventory:move'; from: MoveTarget; to: MoveTarget; quantity: number | null }
  | { type: 'hotbar:select'; slot: number }
  | { type: 'item:use'; hotbarSlot: number }
  | { type: 'craft'; recipeId: RecipeId }
  | { type: 'place:start'; structureId: StructureId }
  | { type: 'place:rotate' }
  | { type: 'place:confirm' }
  | { type: 'place:cancel' }
  | { type: 'storage:move'; structureEntityId: string; from: { kind: 'inventory' | 'storage'; slot: number }; to: { kind: 'inventory' | 'storage'; slot: number } }
  | { type: 'storage:close' }
  | { type: 'respawn' }
  | { type: 'checkpoint:activate'; entityId: string }
  | { type: 'skill:unlock'; skillNodeId: SkillNodeId }
  | { type: 'travel'; dockEntityId: string; destinationIslandId: string };

export interface MapPoiMarker {
  poiId: PoiId;
  name: string;
  tile: TileCoord;
  discovered: boolean;
}

export interface MapHazardMarker {
  hazardId: HazardId;
  name: string;
  tile: TileCoord;
  radiusTiles: number;
  discovered: boolean;
}

/** M14 boss state for the map: roaming circles on this island, this island's guardian and the Final Gate. */
export interface MapBossInfo {
  roaming: { bossId: string; name: string; tile: TileCoord; radiusTiles: number }[];
  guardian: { bossId: string; name: string; alive: boolean; respawnText: string | null } | null;
  gate: { open: boolean; delivered: number; required: number } | null;
}

export const NO_BOSS_INFO: MapBossInfo = { roaming: [], guardian: null, gate: null };

export interface MapSnapshot {
  widthTiles: number;
  heightTiles: number;
  /** One terrain index per tile, row-major (see TERRAIN_TILES in @ashen/worldgen). */
  terrain: Uint8Array;
  discovery: MapDiscovery;
  /** Cells currently visible this frame, keys "cx,cy". */
  visible: ReadonlySet<string>;
  player: TileCoord;
  spawn: TileCoord;
  /** Active camp; null until a campfire exists (M4). */
  camp: TileCoord | null;
  docks: TileCoord[];
  pois: MapPoiMarker[];
  /** Placed hazard discs (poison pools, heat vents) on the discovered part of the island. */
  hazards: MapHazardMarker[];
  /** Resource nodes revealed by skills (M7); empty for now. */
  revealedNodes: { nodeId: ResourceNodeId; tile: TileCoord }[];
  /** Badge placement when the player's checkpoint is on this island; null otherwise. */
  checkpoint: MapCheckpoint | null;
  /** Name of the island that holds the checkpoint when it is not this one. */
  checkpointElsewhere: string | null;
  /** M14 bosses on this island. */
  boss: MapBossInfo;
}

export interface UiState {
  mapOpen: boolean;
  settingsOpen: boolean;
  satchelOpen: boolean;
  inventoryOpen: boolean;
  craftingOpen: boolean;
  storageOpen: boolean;
  skillsOpen: boolean;
  travelOpen: boolean;
  toasts: Toast[];
  /** Set by the scene when Phaser failed to boot. */
  error: string | null;
}

/** True while any modal panel covers the play surface (touch controls hide, the scene blocks actions). */
export const isAnyPanelOpen = (u: UiState): boolean => u.mapOpen || u.settingsOpen || u.satchelOpen || u.inventoryOpen || u.craftingOpen || u.storageOpen || u.skillsOpen || u.travelOpen;

/** Satchel transfers an online session performs. Each call is one user action (a new commandId); `retry` reuses the failed one. */
export interface SatchelOps {
  pack(source: PackSource, stack: InventorySlot, satchelSlot: number | null): void;
  unpack(satchelSlot: number): void;
  /** Sends the failed transfer again with the same commandId (SATCHEL_UNAVAILABLE). */
  retry(commandId: string): void;
}

export interface GameRuntime {
  input: InputState;
  hud: Store<HudState>;
  map: Store<MapSnapshot | null>;
  ui: Store<UiState>;
  settings: Store<Settings>;
  setKeyMove(x: number, y: number): void;
  setTouchMove(x: number, y: number): void;
  press(action: ActionName): void;
  release(action: ActionName): void;
  toggleMap(): void;
  toggleSettings(): void;
  toggleInventory(): void;
  /** Opens or closes the satchel panel; does nothing when the session has no satchel (solo). */
  toggleSatchel(): void;
  toggleCrafting(): void;
  toggleSkills(): void;
  setTravelOpen(open: boolean): void;
  setStorageOpen(open: boolean): void;
  connection: Store<ConnectionState>;
  /** The account satchel and its transfers in flight (online only). */
  satchel: Store<SatchelState>;
  /** Set by an online session while it can move items to and from the satchel. */
  satchelOps: SatchelOps | null;
  /** Set by an online session while it can take its slot back after SESSION_REPLACED. */
  takeOver: (() => void) | null;
  closeAll(): void;
  /** Queue a UI command for the scene. */
  submit(command: UiCommand): void;
  /** Drain queued UI commands (scene only). */
  drain(): UiCommand[];
  toast(text: string, kind?: Toast['kind'], priority?: boolean): void;
  /** Subscribe to simulation events the scene has handled (audio, analytics). Returns unsubscribe. */
  onEvent(listener: (event: GameEvent) => void): () => void;
  /** Publish a game event to listeners (scene only). */
  emit(event: GameEvent): void;
}

/** Events the scene publishes for side listeners such as the audio director. Not persisted. */
export type GameEvent =
  | { kind: 'sim'; event: SimEvent; self: boolean }
  | { kind: 'ui'; name: 'open' | 'close' | 'invalid' | 'select' | 'place' }
  | { kind: 'scene'; name: 'ready' | 'travel' };

const emptyPresses = (): Record<ActionName, number> => ({ attack: 0, dodge: 0, interact: 0, ability: 0, map: 0, inventory: 0, craft: 0 });
const emptyHeld = (): Record<ActionName, boolean> => ({ attack: false, dodge: false, interact: false, ability: false, map: false, inventory: false, craft: false });

export const INITIAL_HUD: HudState = {
  ready: false,
  position: { x: 0, y: 0 },
  tile: { tx: 0, ty: 0 },
  facing: 's',
  anim: 'idle',
  vitals: { health: 100, hunger: 100, stamina: 100 },
  islandName: '',
  biome: 'temperate',
  statuses: [],
  seed: 0,
  discovered: 0,
  fps: 0,
  prompt: null,
  inventory: { slots: [], hotbar: [] },
  equipment: { main_hand: null, body: null },
  activeHotbar: 0,
  gatherProgress: null,
  clockText: '',
  phase: 'day',
  light: 1,
  duskCountdown: null,
  respawnIn: null,
  abilityCooldown: 0,
  skillPoints: 0,
  recipes: [],
  stations: ['hand'],
  storage: null,
  placing: null,
  travel: null,
  party: [],
  skills: [],
  unlockedSkillIds: [],
  characterId: 'rowan',
  islandId: 'island_0',
  respawnText: 'the shore',
  campfireOffer: null,
  atCheckpoint: false,
  bossBars: [],
  bossFight: false,
};

/** ASSUMPTION: toasts auto-dismiss after this long. */
export const TOAST_MS = 2200;

export function createRuntime(settings: Settings = DEFAULT_SETTINGS): GameRuntime {
  const input: InputState = { move: { x: 0, y: 0 }, keyMove: { x: 0, y: 0 }, touchMove: { x: 0, y: 0 }, presses: emptyPresses(), held: emptyHeld() };
  const combine = (): void => {
    const x = input.keyMove.x + input.touchMove.x;
    const y = input.keyMove.y + input.touchMove.y;
    input.move = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
  };
  const ui = createStore<UiState>({ mapOpen: false, settingsOpen: false, satchelOpen: false, inventoryOpen: false, craftingOpen: false, storageOpen: false, skillsOpen: false, travelOpen: false, toasts: [], error: null });
  const connection = createStore<ConnectionState>({ mode: 'local', status: 'offline', joinCode: null, pingMs: null, pending: 0, message: null });
  const closed = { mapOpen: false, settingsOpen: false, satchelOpen: false, inventoryOpen: false, craftingOpen: false, storageOpen: false, skillsOpen: false, travelOpen: false } as const;
  const satchel = createStore<SatchelState>(NO_SATCHEL);
  const queue: UiCommand[] = [];
  let toastId = 0;
  const toastTimers = new Map<number, ReturnType<typeof setTimeout>>();
  const listeners = new Set<(event: GameEvent) => void>();
  const emit = (event: GameEvent): void => {
    for (const l of listeners) l(event);
  };
  /** Applies a panel change and publishes 'open' / 'close' for the audio director when the open state changed. */
  const setPanels = (next: (prev: UiState) => UiState): void => {
    const wasOpen = isAnyPanelOpen(ui.get());
    ui.set(next);
    const isOpen = isAnyPanelOpen(ui.get());
    if (isOpen !== wasOpen) emit({ kind: 'ui', name: isOpen ? 'open' : 'close' });
  };
  return {
    input,
    hud: createStore<HudState>(INITIAL_HUD),
    map: createStore<MapSnapshot | null>(null),
    ui,
    settings: createStore<Settings>(settings),
    setKeyMove: (x, y) => {
      input.keyMove = { x, y };
      combine();
    },
    setTouchMove: (x, y) => {
      input.touchMove = { x, y };
      combine();
    },
    press: (action) => {
      input.presses[action] += 1;
      input.held[action] = true;
    },
    release: (action) => {
      input.held[action] = false;
    },
    toggleMap: () => setPanels((u) => ({ ...u, ...closed, mapOpen: !u.mapOpen })),
    toggleSettings: () => setPanels((u) => ({ ...u, ...closed, settingsOpen: !u.settingsOpen })),
    toggleInventory: () => setPanels((u) => ({ ...u, ...closed, inventoryOpen: !u.inventoryOpen })),
    toggleSatchel: () => {
      if (!satchel.get().available) return;
      setPanels((u) => ({ ...u, ...closed, satchelOpen: !u.satchelOpen }));
    },
    toggleCrafting: () => setPanels((u) => ({ ...u, ...closed, craftingOpen: !u.craftingOpen })),
    toggleSkills: () => setPanels((u) => ({ ...u, ...closed, skillsOpen: !u.skillsOpen })),
    setTravelOpen: (open) => setPanels((u) => ({ ...u, ...closed, travelOpen: open })),
    setStorageOpen: (open) => setPanels((u) => ({ ...u, ...closed, storageOpen: open })),
    connection,
    satchel,
    satchelOps: null,
    takeOver: null,
    closeAll: () => setPanels((u) => ({ ...u, ...closed })),
    submit: (command) => {
      queue.push(command);
      if (command.type === 'hotbar:select') emit({ kind: 'ui', name: 'select' });
    },
    drain: () => queue.splice(0, queue.length),
    toast: (text, kind = 'info', priority = false) => {
      toastId += 1;
      const id = toastId;
      let armed = id;
      ui.set((u) => {
        const r = pushToast(u.toasts, { id, text, kind, ...(priority ? { priority } : {}) });
        armed = r.refreshed ?? id;
        return { ...u, toasts: r.toasts };
      });
      // a collapsed repeat re-arms the toast already on screen
      const timer = toastTimers.get(armed);
      if (timer) clearTimeout(timer);
      toastTimers.set(armed, setTimeout(() => {
        toastTimers.delete(armed);
        ui.set((u) => (u.toasts.some((t) => t.id === armed) ? { ...u, toasts: u.toasts.filter((t) => t.id !== armed) } : u));
      }, TOAST_MS));
    },
    onEvent: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit,
  };
}
