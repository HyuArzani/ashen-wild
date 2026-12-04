import type { EntityId, PlayerId, Vec2 } from '../ids';
import type { Facing } from '../state';

/**
 * M14 boss state (02 §20, 04 §16). Plain data. The `*View` types are what crosses the wire (protocol mirrors them with zod);
 * `SimBoss` and `SimBossZone` add the server-only bookkeeping. Positions and lengths are world units; times are the island's
 * world seconds (`IslandSim.worldSeconds`, the `worldSeconds` of every snapshot and delta) unless a field says clock seconds.
 */

export type BossKindValue = 'guardian' | 'roaming' | 'final';

/**
 * Boss AI states: idle (waiting in its arena, not engaged); engaged (chasing / choosing an attack); telegraph, active, recovery
 * (the current `attack`); stagger (phase change, `stateUntil` = end); hidden (vanish or burrow: untargetable, not drawn);
 * returning (arena reset: walking home, untargetable, full health on arrival); dead.
 */
export type BossAiState = 'idle' | 'engaged' | 'telegraph' | 'active' | 'recovery' | 'stagger' | 'hidden' | 'returning' | 'dead';

/**
 * Attack area, resolved by the server when the telegraph starts and fixed until the attack ends (it never tracks a player).
 *  - line: rectangle from `origin` along unit `direction`, `lengthUnits` long and `widthUnits` wide (centred on the axis).
 *  - cone: sector at `origin` around unit `direction`, reach `radiusUnits`, full opening `angleDegrees`.
 *  - ring: filled circle(s) of `radiusUnits` around the boss (slam chain: 3 centres in walking order).
 *  - zone: circle(s) of `radiusUnits` at `centers`. `safe: true` (Ash Storm) means the circles are the SAFE spots and the whole
 *    arena (`BossView.arenaCenter`, `arenaRadiusUnits`) outside them is hit.
 *  - pull: rectangle like a line; players inside are dragged `pullUnits` toward `origin`.
 */
export type TelegraphGeometry =
  | { shape: 'line'; origin: Vec2; direction: Vec2; lengthUnits: number; widthUnits: number }
  | { shape: 'cone'; origin: Vec2; direction: Vec2; radiusUnits: number; angleDegrees: number }
  | { shape: 'ring'; centers: Vec2[]; radiusUnits: number }
  | { shape: 'zone'; centers: Vec2[]; radiusUnits: number; safe: boolean }
  | { shape: 'pull'; origin: Vec2; direction: Vec2; lengthUnits: number; widthUnits: number; pullUnits: number };

/** The attack a boss is telegraphing, performing or recovering from. Times are island world seconds. */
export interface BossAttackView {
  /** Catalogue attack id (game-data BOSS_ATTACK_IDS), e.g. `matriarch_charge`. */
  attackId: string;
  geometry: TelegraphGeometry;
  telegraphStartsAt: number;
  /** End of the telegraph = moment of impact. activeStartsAt - telegraphStartsAt >= 0.8 always. */
  activeStartsAt: number;
  activeEndsAt: number;
  recoveryEndsAt: number;
  /** When each hit lands (length = the attack's `hits`; slam chain: one per centre, in centre order). */
  hitTimes: number[];
}

/** Everything a client needs to draw one boss, its bar and its telegraph. */
export interface BossView {
  id: EntityId;
  /** Catalogue boss id (game-data BOSS_IDS). An echo carries the guardian's id with `isEcho: true`. */
  bossId: string;
  kind: BossKindValue;
  position: Vec2;
  facing: Facing;
  health: number;
  maxHealth: number;
  /** 0-based current phase; the bar draws `phaseCount` pips. */
  phase: number;
  phaseCount: number;
  ai: BossAiState;
  /** World seconds at which the current ai state ends (stagger, hidden, telegraph...); 0 when open-ended. */
  stateUntil: number;
  /** Warden P3 echo of a defeated guardian (40% health, phase-1 attacks only). */
  isEcho: boolean;
  /** The arena: the boss never leaves this circle; a lair's centre for guardians, the spawn point for roaming bosses. */
  arenaCenter: Vec2;
  arenaRadiusUnits: number;
  attack: BossAttackView | null;
  targetPlayerId: PlayerId | null;
  /** True when 4+ players were in the arena at engage time: maxHealth includes the x1.6 scaling, fixed for the fight. */
  healthScaled: boolean;
}

/** Server-side boss: the view plus AI bookkeeping. Never sent as is. */
export interface SimBoss extends BossView {
  /** Per attack id: world seconds at which it is off cooldown. */
  attackReadyAt: Record<string, number>;
  engagedAt: number | null;
  /** World seconds since which no living player has been inside the arena (reset after the arena's resetSeconds). */
  emptySince: number | null;
  /** Enemies this boss summoned (removed on reset or death). */
  summonEntityIds: EntityId[];
  /** Damage dealt per player this fight (M15 claimableBy and gold use it). */
  damageByPlayer: Record<PlayerId, number>;
  /** Echo only: the Warden entity that called it. */
  ownerBossEntityId: EntityId | null;
  /** Roaming only: it has been out during a night (drowned_marauder leaves at the dawn after its first night). */
  sawNight: boolean;
  /** Max health before 4-player scaling (echo: already x0.4). */
  baseMaxHealth: number;
  /** Vanish / burrow: the attack that starts when `stateUntil` passes while `ai` is hidden. */
  pendingAttackId: string | null;
  /** Hits of the current attack already resolved. */
  hitsDone: number;
  /** Relic granted on this kill (a guardian whose relic is still unclaimed in this world), else null. Set by the world on spawn. */
  relicGrant: string | null;
  /** Drops added to the rolled loot on this kill (the Warden's rolled unique weapon). */
  extraDrops: { itemId: string; quantity: number }[];
  /** Warden only: guardian boss ids defeated in this world (the echo pool), refreshed by the world each tick. */
  echoPool: string[];
  /** Roaming only: circles the boss never enters (20 tiles around waystones and campfires at spawn time). */
  keepOut: { center: Vec2; radiusUnits: number }[];
}

export type BossZoneGeometry =
  | { shape: 'line'; origin: Vec2; direction: Vec2; lengthUnits: number; widthUnits: number }
  | { shape: 'circle'; center: Vec2; radiusUnits: number };

/** A lingering boss zone (thorn row, poison pool, fire trail, shard wall, ember vent). */
export interface BossZoneView {
  id: string;
  ownerBossEntityId: EntityId;
  /** game-data BOSS_ZONE_KINDS. */
  kind: string;
  geometry: BossZoneGeometry;
  createdAt: number;
  /** World seconds at which it disappears (vents: the fight's end, sent as a far time and removed on reset or death). */
  until: number;
  /** Shard wall: nothing walks through it. */
  blocksMovement: boolean;
  /** Ember vents only: dormant, then `telegraphSeconds` of warning, then a `burstSeconds` burst, repeating every `cycleSeconds` from `createdAt`. */
  pulse: { cycleSeconds: number; telegraphSeconds: number; burstSeconds: number } | null;
}

export interface SimBossZone extends BossZoneView {
  damagePerSecond: number;
  touchDamage: number;
  touchIntervalSeconds: number;
  status: { id: 'slow' | 'poison' | 'burn'; durationSeconds: number; magnitude: number } | null;
  /** Vents: damage per burst. */
  burstDamage: number;
  /** Per player: world seconds of the last touch hit. */
  lastTouchAt: Record<PlayerId, number>;
}

/* ---------------------------------------------------------------- world level (one per world, persisted in the save) */

/** One per island: its lair guardian. `defeatedAt` is in clock seconds (`clockSeconds(clock)`), which survive a reload. */
export interface GuardianRecord {
  islandId: string;
  bossId: string;
  /** Clock seconds of the last defeat; null = alive. It respawns at defeatedAt + 2 in-game days. */
  defeatedAt: number | null;
  /** The relic was granted (first kill per world). */
  relicClaimed: boolean;
}

/** One per island: the roaming boss rolled for it and when it is next due (clock seconds). */
export interface RoamingRecord {
  islandId: string;
  bossId: string;
  nextDueAt: number;
  /** Live only (never saved): the entity while it is out. */
  activeEntityId: EntityId | null;
}

export interface BossWorldState {
  guardians: GuardianRecord[];
  roaming: RoamingRecord[];
  /** Relic item ids delivered to the Final Gate, in delivery order. */
  deliveredRelicIds: string[];
  gateOpen: boolean;
  wardenDefeated: boolean;
  /** Rolled once at world creation from the Warden's uniqueWeaponPool (02 §19 step 6). */
  wardenWeaponId: string;
  /** Live only (derived from the plan, never saved): the final island, or null for a legacy 2-island world. */
  finalIslandId: string | null;
}

/* ---------------------------------------------------------------- world view for the client (map, gate panel) */

export interface GuardianView {
  islandId: string;
  bossId: string;
  alive: boolean;
  /** Clock seconds (`clockSeconds(clock)`) at which a defeated guardian returns; null while alive. */
  respawnsAt: number | null;
  relicClaimed: boolean;
}

/** An active roaming boss for the map marker: its zone is the arena circle around its spawn point. */
export interface RoamingMarkerView {
  bossEntityId: EntityId;
  bossId: string;
  islandId: string;
  center: Vec2;
  radiusUnits: number;
}

export interface FinalGateView {
  islandId: string;
  /** The final_gate POI id (`<island>:poi:<n>`) from `island.pois`; '' until the final island has been generated (not located yet). */
  gateEntityId: string;
  /** Relics of the guardians of every non-final island, in plan order (count = islands - 1). */
  requiredRelicIds: string[];
  deliveredRelicIds: string[];
  open: boolean;
}

export interface BossWorldView {
  guardians: GuardianView[];
  roaming: RoamingMarkerView[];
  /** Null for a legacy 2-island world (no final island). */
  gate: FinalGateView | null;
  wardenDefeated: boolean;
}

/** Combat statuses applied by bosses (02 §20). Timed, never saved. */
export type AfflictionKind = 'slow' | 'poison' | 'burn';
