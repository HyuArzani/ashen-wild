import type { EntityId, PlayerId, Vec2 } from '../ids';
import type { Checkpoint, EnemyState, Facing, ItemStack, PlayerState, ResourceNodeState, StructureState, WorldClock, Weather } from '../state';

/**
 * Simulation state for one island. Plain data so it can be snapshotted,
 * diffed and persisted. Times are world seconds (`IslandSim.worldSeconds`).
 */

export interface GatherProgress {
  nodeEntityId: EntityId;
  commandId: string;
  startedAt: number;
  endsAt: number;
}

export interface SimPlayer extends PlayerState {
  /** Unlocked progression milestones. */
  milestoneIds: string[];
  /** First-time item pickups, for `item_discovered` unlocks. */
  discoveredItemIds: string[];
  /** POIs this player has visited. */
  discoveredPoiIds: string[];
  attackReadyAt: number;
  /** Dodge movement window end. */
  dodgeUntil: number;
  invulnerableUntil: number;
  abilityReadyAt: number;
  /** Quick Harvest buff end, 0 when inactive. */
  quickHarvestUntil: number;
  gather: GatherProgress | null;
  /** When a dead player may respawn. */
  respawnAt: number | null;
  /** Seconds spent at zero hunger (starvation grace). */
  starvingSeconds: number;
  lastDamagedAt: number;
  /**
   * M13 timed statuses (world seconds, 0 or absent = inactive). Not saved: like `quickHarvestUntil` they restart on load.
   * `poisonWardUntil` comes from a herbal tonic, `warmthUntil` from a warming stew.
   */
  poisonWardUntil?: number;
  warmthUntil?: number;
  /** M13: server-derived exposure flags so a client never replays hazard geometry. `poisoned`: standing in a poison pool without a ward. `chilled`: on a cold island, outside campfire light, without warmth. Absent = false. */
  poisoned?: boolean;
  chilled?: boolean;
}

export type EnemyAttackKind = 'charge' | 'lunge' | 'slam' | 'sweep';

export interface SimEnemy extends EnemyState {
  zoneId: string;
  /** World time at which the current AI state ends (telegraph, attack, recovery). */
  stateUntil: number;
  attackReadyAt: number;
  /** Attack being telegraphed or executed. */
  attack: EnemyAttackKind | null;
  /** Normalised direction of a charge or lunge. */
  attackDir: Vec2;
  /** Whether the active attack already connected (one hit per attack). */
  attackLanded: boolean;
  /** For charges: where the charge started, to measure distance travelled. */
  attackOrigin: Vec2;
  /** World time at which a dead enemy respawns. */
  respawnAt: number | null;
  lastHitAt: number;
  patrolTarget: Vec2 | null;
}

export interface HealingZone {
  id: string;
  ownerPlayerId: PlayerId;
  center: Vec2;
  radiusUnits: number;
  healthPerSecond: number;
  until: number;
}

export interface DeathCacheSim {
  id: EntityId;
  ownerPlayerId: PlayerId;
  position: Vec2;
  items: ItemStack[];
  expiresAt: number;
  recovered: boolean;
}

export interface EnemyZoneSim {
  id: string;
  enemyId: string;
  center: Vec2;
  radiusUnits: number;
  count: number;
}

export interface IslandSim {
  islandId: string;
  worldSeconds: number;
  clock: WorldClock;
  weather: Weather;
  bounds: { widthTiles: number; heightTiles: number };
  spawn: Vec2;
  players: Record<PlayerId, SimPlayer>;
  nodes: Record<EntityId, ResourceNodeState>;
  structures: Record<EntityId, StructureState>;
  enemies: Record<EntityId, SimEnemy>;
  zones: EnemyZoneSim[];
  healingZones: HealingZone[];
  deathCaches: Record<EntityId, DeathCacheSim>;
  /** Monotonic counter for minting entity ids. */
  nextSerial: number;
}

/** Discrete outcomes the presentation layer and the network layer react to. */
export type SimEvent =
  | { type: 'player:damaged'; playerId: PlayerId; amount: number; sourceEntityId: EntityId | null }
  | { type: 'player:healed'; playerId: PlayerId; amount: number }
  | { type: 'player:ate'; playerId: PlayerId; itemId: string }
  | { type: 'player:died'; playerId: PlayerId; cacheId: EntityId | null }
  | { type: 'player:respawned'; playerId: PlayerId; position: Vec2 }
  | { type: 'player:dodged'; playerId: PlayerId }
  | { type: 'player:attacked'; playerId: PlayerId; facing: Facing; hitEntityIds: EntityId[] }
  | { type: 'player:ability'; playerId: PlayerId; kind: string }
  | { type: 'player:milestone'; playerId: PlayerId; milestoneId: string; skillPoints: number }
  | { type: 'player:recipe_unlocked'; playerId: PlayerId; recipeId: string }
  | { type: 'player:starving'; playerId: PlayerId }
  | { type: 'node:harvested'; playerId: PlayerId; nodeEntityId: EntityId; granted: ItemStack[]; depleted: boolean; node: ResourceNodeState }
  | { type: 'node:regrown'; nodeEntityId: EntityId; node: ResourceNodeState }
  | { type: 'tool:broke'; playerId: PlayerId; itemId: string }
  | { type: 'craft:completed'; playerId: PlayerId; recipeId: string; output: ItemStack }
  | { type: 'structure:placed'; playerId: PlayerId; structureEntityId: EntityId; structureId: string; structure: StructureState }
  | { type: 'structure:storage'; structureEntityId: EntityId; storage: (ItemStack | null)[] }
  | { type: 'enemy:spawned'; enemyEntityId: EntityId; enemy: SimEnemy }
  | { type: 'enemy:telegraph'; enemyEntityId: EntityId; attack: EnemyAttackKind; durationSeconds: number }
  | { type: 'enemy:attack'; enemyEntityId: EntityId; attack: EnemyAttackKind }
  | { type: 'enemy:damaged'; enemyEntityId: EntityId; amount: number; byPlayerId: PlayerId }
  | { type: 'enemy:died'; enemyEntityId: EntityId; drops: ItemStack[]; byPlayerId: PlayerId | null; position: Vec2 }
  | { type: 'enemy:retreat'; enemyEntityId: EntityId }
  | { type: 'cache:created'; cache: DeathCacheSim }
  | { type: 'cache:expired'; cacheId: EntityId }
  | { type: 'cache:recovered'; cacheId: EntityId; playerId: PlayerId; items: ItemStack[] }
  | { type: 'player:skill'; playerId: PlayerId; skillNodeId: string }
  | { type: 'player:checkpoint_set'; playerId: PlayerId; checkpoint: Checkpoint; source: 'activated' | 'placed' }
  /** M13: hazard damage (poison pool tick, heat vent burst). Replaces `player:damaged` for these sources. `hazardEntityId` is the placed hazard's id (`<island>:hazard:<n>`). */
  | { type: 'hazard:damaged'; playerId: PlayerId; hazardId: string; hazardEntityId: string; amount: number }
  /** M13: a timed status started (active true, untilWorldSeconds set) or ended (active false, until 0). Sent for the receiving player's own statuses. */
  | { type: 'player:status'; playerId: PlayerId; status: 'poison_ward' | 'warmth'; active: boolean; untilWorldSeconds: number }
  | { type: 'island:transition'; playerIds: PlayerId[]; fromIslandId: string; toIslandId: string }
  | { type: 'clock:phase'; phase: 'dawn' | 'day' | 'dusk' | 'night' }
  | { type: 'command:rejected'; playerId: PlayerId; commandId: string; reason: string };

export type SimRejectReason =
  | 'DUPLICATE_COMMAND'
  | 'NOT_ALIVE'
  | 'OUT_OF_RANGE'
  | 'COOLDOWN'
  | 'INSUFFICIENT_STAMINA'
  | 'INVALID_TARGET'
  | 'MISSING_TOOL'
  | 'NODE_DEPLETED'
  | 'INVENTORY_FULL'
  | 'INSUFFICIENT_INGREDIENTS'
  | 'RECIPE_LOCKED'
  | 'WRONG_STATION'
  | 'INVALID_PLACEMENT'
  | 'NOT_EDIBLE'
  | 'INVALID_DESTINATION'
  | 'DESTINATION_LOCKED'
  | 'INSUFFICIENT_SKILL_POINTS'
  | 'NOT_A_CHECKPOINT'
  | 'NOT_YOUR_CAMPFIRE'
  | 'ALREADY_ACTIVE'
  | 'BUSY';
