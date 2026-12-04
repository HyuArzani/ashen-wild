import { ATTACK_ARC_RADIANS, ATTACK_RANGE_UNITS, UNARMED_DAMAGE, applyDamageToPlayer, facingVector, findBestWeapon, inArc, rollDrops } from '../combat';
import { BALANCE, WORLD_GRID } from '../constants';
import { createEnemy } from '../enemy-ai';
import type { Vec2 } from '../ids';
import { facingFromVector, stepPosition, worldToTile, type IsBlocked } from '../movement';
import type { ItemStack } from '../state';
import type { BossAttackView, BossKindValue, SimBoss, SimBossZone, TelegraphGeometry } from './boss-state';
import type { AfflictionInfo, BossAttackInfo, BossContent, BossInfo, SimContent } from './content';
import type { IslandSim, SimEvent, SimPlayer } from './state';

/**
 * M14 boss rules for one island (02 §20, 04 §16, 05 §13). Pure. A second state machine next to enemy-ai:
 * idle -> engaged -> (pick an attack by range and cooldown) -> [hidden] -> telegraph -> active -> recovery -> engaged,
 * stagger on every phase change, reset when the arena has had no living player for the arena's reset time.
 */

const TILE = WORLD_GRID.tileSizeUnits;
/** ASSUMPTION: a boss's body radius for player swings (bosses are 3-4x a common enemy, 03 §9a). */
export const BOSS_HIT_RADIUS_UNITS = 40;
/** ASSUMPTION: player body radius for boss attack areas (same as enemy contact). */
export const BOSS_TARGET_RADIUS_UNITS = 14;
/** ASSUMPTION: a boss stops closing in at this distance from its target. */
export const BOSS_STOP_DISTANCE_UNITS = 40;
/** ASSUMPTION (M14-04): seconds between the Warden engaging and its first telegraph. */
export const WARDEN_ENGAGE_DELAY_SECONDS = 1.5;
/** ASSUMPTION: Wyrm P2 ember vents: radius 1.5 tiles, the heat-vent cycle (12 damage, 6 s, 1.2 s warning, 0.5 s burst). */
export const EMBER_VENT = { radiusTiles: 1.5, cycleSeconds: 6, telegraphSeconds: 1.2, burstSeconds: 0.5, damage: 12 } as const;
/** Vents last for the fight; removed on reset or death. */
const FIGHT_LONG_SECONDS = 3600;
/** ASSUMPTION: a pull never drags a player closer than this to the boss. */
const PULL_MIN_DISTANCE_UNITS = 40;
/** ASSUMPTION: summons appear within this distance of the boss. */
const SUMMON_SCATTER_UNITS = 3 * TILE;



export const bossesOf = (sim: IslandSim): Record<string, SimBoss> => sim.bosses ?? {};
export const bossZonesOf = (sim: IslandSim): SimBossZone[] => sim.bossZones ?? [];

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
function unit(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y);
  return l === 0 ? { x: 0, y: 1 } : { x: v.x / l, y: v.y / l };
}

/* ------------------------------------------------------------------------------------------------ geometry and tests */

/** Inside a rectangle from `origin` along unit `dir`, `length` long, `width` wide; `pad` widens it by a body radius. */
export function inRect(p: Vec2, origin: Vec2, dir: Vec2, length: number, width: number, pad: number): boolean {
  const vx = p.x - origin.x;
  const vy = p.y - origin.y;
  const along = vx * dir.x + vy * dir.y;
  const across = Math.abs(vx * dir.y - vy * dir.x);
  return along >= -pad && along <= length + pad && across <= width / 2 + pad;
}

const inCircle = (p: Vec2, c: Vec2, r: number, pad: number): boolean => dist(p, c) <= r + pad;

/** Whether a body at `p` is inside the attack area (for `safe` zones: whether it is inside the arena and outside every safe circle). */
export function inGeometry(p: Vec2, g: TelegraphGeometry, pad: number, arena: { center: Vec2; radiusUnits: number }, hitIndex: number | null = null): boolean {
  switch (g.shape) {
    case 'line':
    case 'pull':
      return inRect(p, g.origin, g.direction, g.lengthUnits, g.widthUnits, pad);
    case 'cone':
      return inArc(g.origin, g.direction, p, g.radiusUnits, (g.angleDegrees * Math.PI) / 180, pad);
    case 'ring': {
      const centers = hitIndex !== null && g.centers.length > 1 ? [g.centers[Math.min(hitIndex, g.centers.length - 1)] as Vec2] : g.centers;
      return centers.some((c) => inCircle(p, c, g.radiusUnits, pad));
    }
    case 'zone':
      if (g.safe) return inCircle(p, arena.center, arena.radiusUnits, 0) && !g.centers.some((c) => inCircle(p, c, g.radiusUnits, 0));
      return g.centers.some((c) => inCircle(p, c, g.radiusUnits, pad));
  }
}

/** Tile collision plus shard walls (zones that block movement). */
export function zoneBlocker(sim: IslandSim, isBlocked: IsBlocked): IsBlocked {
  const walls = bossZonesOf(sim).filter((z) => z.blocksMovement && sim.worldSeconds <= z.until);
  if (walls.length === 0) return isBlocked;
  return (tx, ty) => {
    if (isBlocked(tx, ty)) return true;
    const c = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
    return walls.some((z) => (z.geometry.shape === 'line' ? inRect(c, z.geometry.origin, z.geometry.direction, z.geometry.lengthUnits, z.geometry.widthUnits, 0) : inCircle(c, z.geometry.center, z.geometry.radiusUnits, 0)));
  };
}

function walkable(sim: IslandSim, blocked: IsBlocked, p: Vec2): boolean {
  if (p.x < 0 || p.y < 0 || p.x >= sim.bounds.widthTiles * TILE || p.y >= sim.bounds.heightTiles * TILE) return false;
  return !blocked(worldToTile(p.x), worldToTile(p.y));
}

/** A random walkable point within `radius` of `center` (never on a blocked tile); falls back to `center`, then null. */
export function randomWalkablePoint(sim: IslandSim, blocked: IsBlocked, center: Vec2, radius: number, random: () => number, accept: (p: Vec2) => boolean = () => true, attempts = 32): Vec2 | null {
  for (let i = 0; i < attempts; i += 1) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * radius;
    const p = { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r };
    if (walkable(sim, blocked, p) && accept(p)) return p;
  }
  return walkable(sim, blocked, center) && accept(center) ? { ...center } : null;
}

/* ------------------------------------------------------------------------------------------------ construction */

export interface NewBossInput {
  id: string;
  def: BossInfo;
  position: Vec2;
  arenaCenter: Vec2;
  isEcho?: boolean;
  relicGrant?: string | null;
  extraDrops?: ItemStack[];
  echoPool?: string[];
  keepOut?: { center: Vec2; radiusUnits: number }[];
  ownerBossEntityId?: string | null;
  /** Echoes: health share of the guardian (0.4). */
  healthFraction?: number;
  /** Echoes take their owner's arena. */
  arenaRadiusUnits?: number;
}

export function createSimBoss(input: NewBossInput): SimBoss {
  const isEcho = input.isEcho === true;
  const health = input.def.health * (input.healthFraction ?? 1);
  return {
    id: input.id,
    bossId: input.def.id,
    kind: input.def.kind as BossKindValue,
    position: { ...input.position },
    facing: 's',
    health,
    maxHealth: health,
    phase: 0,
    phaseCount: isEcho ? 1 : input.def.phases.length,
    ai: 'idle',
    stateUntil: 0,
    isEcho,
    arenaCenter: { ...input.arenaCenter },
    arenaRadiusUnits: input.arenaRadiusUnits ?? input.def.arena.radiusTiles * TILE,
    attack: null,
    targetPlayerId: null,
    healthScaled: false,
    attackReadyAt: {},
    engagedAt: null,
    emptySince: null,
    summonEntityIds: [],
    damageByPlayer: {},
    ownerBossEntityId: input.ownerBossEntityId ?? null,
    sawNight: false,
    baseMaxHealth: health,
    pendingAttackId: null,
    hitsDone: 0,
    relicGrant: input.relicGrant ?? null,
    extraDrops: input.extraDrops ?? [],
    echoPool: input.echoPool ?? [],
    keepOut: input.keepOut ?? [],
  };
}

export function withBoss(sim: IslandSim, boss: SimBoss): IslandSim {
  return { ...sim, bosses: { ...bossesOf(sim), [boss.id]: boss } };
}

/** Removes a boss with its lingering zones, its living summons and (for the Warden) its echoes. Summons are dropped from the enemy table. */
export function removeBoss(sim: IslandSim, bossId: string, opts: { keepSummons?: boolean } = {}): IslandSim {
  const boss = bossesOf(sim)[bossId];
  if (!boss) return sim;
  const bosses = { ...bossesOf(sim) };
  delete bosses[bossId];
  for (const b of Object.values(bosses)) if (b.ownerBossEntityId === bossId) delete bosses[b.id];
  const owners = new Set([bossId, ...Object.values(bossesOf(sim)).filter((b) => b.ownerBossEntityId === bossId).map((b) => b.id)]);
  let enemies = sim.enemies;
  if (opts.keepSummons !== true) {
    enemies = { ...sim.enemies };
    for (const b of Object.values(bossesOf(sim))) if (owners.has(b.id)) for (const id of b.summonEntityIds) delete enemies[id];
  }
  return { ...sim, enemies, bosses, bossZones: bossZonesOf(sim).filter((z) => !owners.has(z.ownerBossEntityId)) };
}

/* ------------------------------------------------------------------------------------------------ afflictions */

const afflictionActive = (p: SimPlayer, id: AfflictionInfo['id'], now: number): boolean => (id === 'slow' ? (p.slowUntil ?? 0) : id === 'poison' ? (p.poisonUntil ?? 0) : (p.burnUntil ?? 0)) > now;

/** Starts or refreshes an affliction (never stacks). Emits `player:affliction` only when it was not already active. */
export function applyAffliction(p: SimPlayer, a: AfflictionInfo, now: number, events: SimEvent[]): SimPlayer {
  const until = now + a.durationSeconds;
  const was = afflictionActive(p, a.id, now);
  const next: SimPlayer =
    a.id === 'slow'
      ? { ...p, slowUntil: Math.max(p.slowUntil ?? 0, until), slowFraction: Math.max(was ? (p.slowFraction ?? 0) : 0, a.magnitude) }
      : a.id === 'poison'
        ? { ...p, poisonUntil: Math.max(p.poisonUntil ?? 0, until), poisonPerSecond: Math.max(was ? (p.poisonPerSecond ?? 0) : 0, a.magnitude) }
        : { ...p, burnUntil: Math.max(p.burnUntil ?? 0, until), burnPerSecond: Math.max(was ? (p.burnPerSecond ?? 0) : 0, a.magnitude) };
  if (!was) events.push({ type: 'player:affliction', playerId: p.id, status: a.id, active: true, untilWorldSeconds: until, magnitude: a.magnitude });
  return next;
}

/** Movement multiplier while slowed (1 when not). */
export const slowMultiplier = (p: SimPlayer, now: number): number => ((p.slowUntil ?? 0) > now ? Math.max(0, 1 - (p.slowFraction ?? 0)) : 1);

/** Expiry (with an `active: false` event) and the once-per-second poison and burn ticks. */
function stepAfflictions(p0: SimPlayer, now: number, prevNow: number, content: SimContent, events: SimEvent[]): { player: SimPlayer; died: boolean } {
  let p = p0;
  let died = false;
  const tick = Math.floor(now) > Math.floor(prevNow);
  for (const id of ['slow', 'poison', 'burn'] as const) {
    const until = id === 'slow' ? p.slowUntil : id === 'poison' ? p.poisonUntil : p.burnUntil;
    if (until === undefined || until === 0) continue;
    if (until <= now) {
      events.push({ type: 'player:affliction', playerId: p.id, status: id, active: false, untilWorldSeconds: 0, magnitude: 0 });
      p = id === 'slow' ? { ...p, slowUntil: 0, slowFraction: 0 } : id === 'poison' ? { ...p, poisonUntil: 0, poisonPerSecond: 0 } : { ...p, burnUntil: 0, burnPerSecond: 0 };
      continue;
    }
    const dps = id === 'poison' ? (p.poisonPerSecond ?? 0) : id === 'burn' ? (p.burnPerSecond ?? 0) : 0;
    if (tick && dps > 0 && p.lifeState === 'alive') {
      const d = applyDamageToPlayer({ player: p, amount: dps, sourceEntityId: null, content, now });
      p = d.player;
      events.push(...d.events);
      if (d.died) died = true;
    }
  }
  return { player: p, died };
}

/* ------------------------------------------------------------------------------------------------ step */

export interface BossStepContext {
  content: SimContent;
  bosses: BossContent;
  random: () => number;
  isBlocked: IsBlocked;
  now: number;
  prevNow: number;
  dt: number;
  /** Drops a dead player's cache (step.ts `settleDeath`). */
  settleDeath: (sim: IslandSim, player: SimPlayer, events: SimEvent[]) => { next: IslandSim; p: SimPlayer };
}

const livingInArena = (sim: IslandSim, b: SimBoss): SimPlayer[] => Object.values(sim.players).filter((p) => p.lifeState === 'alive' && dist(p.position, b.arenaCenter) <= b.arenaRadiusUnits);

function phaseAttackIds(def: BossInfo, b: SimBoss): readonly string[] {
  const phase = def.phases[b.isEcho ? 0 : b.phase] ?? def.phases[0];
  return phase?.attackIds ?? [];
}

function canStand(sim: IslandSim, blocked: IsBlocked, b: SimBoss, p: Vec2): boolean {
  if (!walkable(sim, blocked, p)) return false;
  if (dist(p, b.arenaCenter) > b.arenaRadiusUnits) return false;
  return !b.keepOut.some((k) => dist(p, k.center) < k.radiusUnits);
}

/** Damages (and maybe kills) a player inside a boss step. */
function hurt(sim: IslandSim, playerId: string, amount: number, source: string, ctx: BossStepContext, events: SimEvent[]): IslandSim {
  const p = sim.players[playerId];
  if (!p || p.lifeState !== 'alive' || amount <= 0) return sim;
  const d = applyDamageToPlayer({ player: p, amount, sourceEntityId: source, content: ctx.content, now: ctx.now });
  events.push(...d.events);
  let next: IslandSim = { ...sim, players: { ...sim.players, [p.id]: d.player } };
  if (d.died) {
    const s = ctx.settleDeath(next, d.player, events);
    next = { ...s.next, players: { ...s.next.players, [p.id]: s.p } };
  }
  return next;
}

function setPlayer(sim: IslandSim, p: SimPlayer): IslandSim {
  return { ...sim, players: { ...sim.players, [p.id]: p } };
}

/** Advances every boss and lingering zone on the island, and every player's afflictions. */
export function stepIslandBosses(sim0: IslandSim, ctx: BossStepContext, events: SimEvent[]): IslandSim {
  let sim = sim0;
  const { now } = ctx;
  // afflictions
  for (const p0 of Object.values(sim.players)) {
    if (p0.slowUntil === undefined && p0.poisonUntil === undefined && p0.burnUntil === undefined) continue;
    const r = stepAfflictions(p0, now, ctx.prevNow, ctx.content, events);
    sim = setPlayer(sim, r.player);
    if (r.died) {
      const s = ctx.settleDeath(sim, r.player, events);
      sim = setPlayer(s.next, s.p);
    }
  }
  if (Object.keys(bossesOf(sim)).length === 0 && bossZonesOf(sim).length === 0) return sim;
  for (const id of Object.keys(bossesOf(sim))) {
    const b = bossesOf(sim)[id];
    if (!b) continue;
    sim = stepBoss(sim, b, ctx, events);
  }
  return stepZones(sim, ctx, events);
}

function stepBoss(sim0: IslandSim, b0: SimBoss, ctx: BossStepContext, events: SimEvent[]): IslandSim {
  const def = ctx.bosses.boss(b0.bossId);
  if (!def) return sim0;
  let sim = sim0;
  let b = b0;
  const { now } = ctx;
  const inArena = livingInArena(sim, b);
  if (b.ai === 'idle') {
    if (inArena.length === 0) return sim;
    b = engage(b, def, inArena, ctx, events);
  }
  // 15 s with nobody alive in the arena: reset
  if (inArena.length === 0) {
    const since = b.emptySince ?? now;
    if (now - since >= def.arena.resetSeconds) return resetBoss(withBoss(sim, b), b.id, events);
    b = { ...b, emptySince: since };
  } else if (b.emptySince !== null) b = { ...b, emptySince: null };

  const blocked = zoneBlocker(sim, ctx.isBlocked);
  if (b.ai === 'stagger' && now >= b.stateUntil) b = { ...b, ai: 'engaged', stateUntil: 0 };
  if (b.ai === 'hidden' && now >= b.stateUntil) {
    const a = def.attacks.find((x) => x.id === b.pendingAttackId);
    b = a ? beginTelegraph(sim, blocked, b, a, ctx, events) : { ...b, ai: 'engaged', pendingAttackId: null };
  }
  if (b.ai === 'telegraph' && b.attack && now >= b.attack.activeStartsAt) b = { ...b, ai: 'active', stateUntil: b.attack.activeEndsAt, hitsDone: 0 };
  if (b.ai === 'active' && b.attack) {
    const a = def.attacks.find((x) => x.id === b.attack?.attackId);
    if (a) {
      const r = stepActive(sim, blocked, b, a, def, ctx, events);
      sim = r.sim;
      b = r.boss;
    }
    if (b.attack && now >= b.attack.activeEndsAt) b = { ...b, ai: 'recovery', stateUntil: b.attack.recoveryEndsAt };
  }
  if (b.ai === 'recovery' && b.attack && now >= b.attack.recoveryEndsAt) b = { ...b, ai: 'engaged', attack: null, stateUntil: 0 };
  if (b.ai === 'engaged') {
    const r = decide(sim, blocked, b, def, inArena, ctx, events);
    b = r;
  }
  return withBoss(sim, b);
}

function engage(b: SimBoss, def: BossInfo, inArena: SimPlayer[], ctx: BossStepContext, events: SimEvent[]): SimBoss {
  const rules = ctx.bosses.bossRules;
  const scaled = !b.isEcho && inArena.length >= rules.healthScaleMinPlayers;
  const scale = scaled ? rules.healthScaleMultiplier : 1;
  const maxHealth = b.baseMaxHealth * scale;
  const health = Math.min(maxHealth, b.health * scale);
  events.push({ type: 'boss:engaged', bossEntityId: b.id, bossId: b.bossId, maxHealth, healthScaled: scaled, playerIds: inArena.map((p) => p.id) });
  // M14-04: the Warden gives the party a moment before its first telegraph
  const delay = b.kind === 'final' ? WARDEN_ENGAGE_DELAY_SECONDS : 0;
  const attackReadyAt = delay > 0 ? Object.fromEntries(def.attacks.map((a) => [a.id, Math.max(b.attackReadyAt[a.id] ?? 0, ctx.now + delay)])) : b.attackReadyAt;
  return { ...b, ai: 'engaged', engagedAt: ctx.now, emptySince: null, healthScaled: scaled, maxHealth, health, attackReadyAt };
}

/** Pick by range and cooldown, never at random: signature moves (summons, echoes, safe-zone storms, vanish, burrow) first when ready, else the shortest-range ready attack that reaches the target. */
export function chooseAttack(def: BossInfo, b: SimBoss, distanceToTarget: number, now: number, echoAlive: boolean): BossAttackInfo | null {
  const ids = new Set(phaseAttackIds(def, b));
  const ready = def.attacks.filter((a) => ids.has(a.id) && (b.attackReadyAt[a.id] ?? 0) <= now && (!a.summonsEcho || (b.echoPool.length > 0 && !echoAlive)));
  const reach = (a: BossAttackInfo): boolean => distanceToTarget <= a.rangeTiles * TILE + BOSS_TARGET_RADIUS_UNITS;
  const signature = ready.find((a) => reach(a) && (a.summons.length > 0 || a.summonsEcho || a.safeZones || a.movement === 'vanish' || a.movement === 'burrow'));
  if (signature) return signature;
  const usable = ready.filter(reach).sort((x, y) => x.rangeTiles - y.rangeTiles);
  return usable[0] ?? null;
}

function decide(sim: IslandSim, blocked: IsBlocked, b: SimBoss, def: BossInfo, inArena: SimPlayer[], ctx: BossStepContext, events: SimEvent[]): SimBoss {
  if (inArena.length === 0) return { ...b, targetPlayerId: null };
  const target = [...inArena].sort((x, y) => dist(x.position, b.position) - dist(y.position, b.position))[0] as SimPlayer;
  const d = dist(target.position, b.position);
  const echoAlive = Object.values(bossesOf(sim)).some((x) => x.ownerBossEntityId === b.id && x.isEcho);
  const a = chooseAttack(def, b, d, ctx.now, echoAlive);
  const facing = facingFromVector(unit({ x: target.position.x - b.position.x, y: target.position.y - b.position.y }), b.facing);
  let next: SimBoss = { ...b, targetPlayerId: target.id, facing };
  if (a) {
    if (a.hiddenSeconds > 0) {
      const total = a.hiddenSeconds + a.telegraphSeconds + a.activeSeconds + a.recoverySeconds;
      return { ...next, ai: 'hidden', stateUntil: ctx.now + a.hiddenSeconds, pendingAttackId: a.id, attack: null, attackReadyAt: { ...next.attackReadyAt, [a.id]: ctx.now + total + a.cooldownSeconds } };
    }
    return beginTelegraph(sim, blocked, next, a, ctx, events);
  }
  if (d > BOSS_STOP_DISTANCE_UNITS) {
    const pos = stepPosition(next.position, unit({ x: target.position.x - next.position.x, y: target.position.y - next.position.y }), ctx.dt, sim.bounds, blocked, Math.min(def.moveSpeed, BALANCE.movement.speedUnitsPerSecond));
    if (canStand(sim, blocked, next, pos)) next = { ...next, position: pos };
  }
  return next;
}

function farthestInArena(sim: IslandSim, b: SimBoss): SimPlayer | undefined {
  return livingInArena(sim, b).sort((x, y) => dist(y.position, b.position) - dist(x.position, b.position))[0];
}

/** Resolves where the attack lands, fixed for the rest of the attack (04 §16: the client never re-derives it). */
export function resolveGeometry(sim: IslandSim, blocked: IsBlocked, b: SimBoss, a: BossAttackInfo, random: () => number): TelegraphGeometry {
  const target = (b.targetPlayerId ? sim.players[b.targetPlayerId] : undefined) ?? farthestInArena(sim, b);
  const targetPos = target?.position ?? b.position;
  const dir = unit({ x: targetPos.x - b.position.x, y: targetPos.y - b.position.y });
  const radius = (a.radiusTiles ?? 1) * TILE;
  const arenaPoint = (): Vec2 => randomWalkablePoint(sim, blocked, b.arenaCenter, b.arenaRadiusUnits - radius, random) ?? { ...b.arenaCenter };
  const centersFor = (): Vec2[] => {
    switch (a.aim) {
      case 'self':
        return [{ ...b.position }];
      case 'target':
        return [{ ...targetPos }];
      case 'farthest': {
        const far = farthestInArena(sim, b)?.position ?? targetPos;
        if (a.movement !== 'vanish') return [{ ...far }];
        // reappear just behind the farthest player, on walkable ground inside the arena (else on the player's own spot)
        const away = unit({ x: far.x - b.position.x, y: far.y - b.position.y });
        const behind = { x: far.x + away.x * 48, y: far.y + away.y * 48 };
        return [canStand(sim, blocked, b, behind) ? behind : { ...far }];
      }
      case 'players': {
        const under = livingInArena(sim, b).slice(0, a.zoneCount).map((p) => ({ ...p.position }));
        while (under.length < a.zoneCount) under.push(arenaPoint());
        return under;
      }
      case 'arena':
        return Array.from({ length: a.zoneCount }, arenaPoint);
      case 'facing':
      case 'shoreline':
        return Array.from({ length: a.zoneCount }, (_, i) => ({ x: b.position.x + dir.x * i * 2.5 * TILE, y: b.position.y + dir.y * i * 2.5 * TILE }));
    }
  };
  switch (a.shape) {
    case 'line':
    case 'pull': {
      const length = (a.lengthTiles ?? 1) * TILE;
      const width = (a.widthTiles ?? 1) * TILE;
      if (a.aim === 'target' || a.aim === 'shoreline') {
        // a wall across the target's path (Shard Wall), or a sweep through the target across the boss's line (Tidal Sweep)
        const across = { x: -dir.y, y: dir.x };
        const origin = { x: targetPos.x - across.x * (length / 2), y: targetPos.y - across.y * (length / 2) };
        return a.shape === 'pull'
          ? { shape: 'pull', origin, direction: across, lengthUnits: length, widthUnits: width, pullUnits: (a.pullTiles ?? 0) * TILE }
          : { shape: 'line', origin, direction: across, lengthUnits: length, widthUnits: width };
      }
      const origin = { ...b.position };
      return a.shape === 'pull'
        ? { shape: 'pull', origin, direction: dir, lengthUnits: length, widthUnits: width, pullUnits: (a.pullTiles ?? 0) * TILE }
        : { shape: 'line', origin, direction: dir, lengthUnits: length, widthUnits: width };
    }
    case 'cone':
      return { shape: 'cone', origin: { ...b.position }, direction: dir, radiusUnits: radius, angleDegrees: a.angleDegrees ?? 90 };
    case 'ring':
      return { shape: 'ring', centers: centersFor(), radiusUnits: radius };
    case 'zone':
      return { shape: 'zone', centers: centersFor(), radiusUnits: radius, safe: a.safeZones };
  }
}

function beginTelegraph(sim: IslandSim, blocked: IsBlocked, b0: SimBoss, a: BossAttackInfo, ctx: BossStepContext, events: SimEvent[]): SimBoss {
  const now = ctx.now;
  const geometry = resolveGeometry(sim, blocked, b0, a, ctx.random);
  let b = b0;
  // vanish and burrow surface at the marked spot
  if ((a.movement === 'vanish' || a.movement === 'burrow') && geometry.shape === 'zone') {
    const c = geometry.centers[0];
    if (c && canStand(sim, blocked, b, c)) b = { ...b, position: { ...c } };
  }
  const activeStartsAt = now + a.telegraphSeconds;
  const activeEndsAt = activeStartsAt + a.activeSeconds;
  const recoveryEndsAt = activeEndsAt + a.recoverySeconds;
  const hits = Math.max(1, a.hits);
  const hitTimes = Array.from({ length: hits }, (_, i) => activeStartsAt + (hits > 1 ? (i * a.activeSeconds) / hits : 0));
  const attack: BossAttackView = { attackId: a.id, geometry, telegraphStartsAt: now, activeStartsAt, activeEndsAt, recoveryEndsAt, hitTimes };
  events.push({ type: 'boss:telegraph', bossEntityId: b.id, attack });
  const readyAt = a.hiddenSeconds > 0 ? (b.attackReadyAt[a.id] ?? recoveryEndsAt + a.cooldownSeconds) : recoveryEndsAt + a.cooldownSeconds;
  return { ...b, ai: 'telegraph', stateUntil: activeStartsAt, attack, pendingAttackId: null, hitsDone: 0, attackReadyAt: { ...b.attackReadyAt, [a.id]: readyAt } };
}

/** Last standable point along a line from the boss (charges and lunges stop at walls, water and the arena edge). */
function lastStandable(sim: IslandSim, blocked: IsBlocked, b: SimBoss, origin: Vec2, dir: Vec2, length: number): Vec2 {
  let best = b.position;
  for (let d = 8; d <= length; d += 8) {
    const p = { x: origin.x + dir.x * d, y: origin.y + dir.y * d };
    if (!canStand(sim, blocked, b, p)) break;
    best = p;
  }
  return best;
}

function stepActive(sim0: IslandSim, blocked: IsBlocked, b0: SimBoss, a: BossAttackInfo, def: BossInfo, ctx: BossStepContext, events: SimEvent[]): { sim: IslandSim; boss: SimBoss } {
  let sim = sim0;
  let b = b0;
  const attack = b.attack as BossAttackView;
  const g = attack.geometry;
  const arena = { center: b.arenaCenter, radiusUnits: b.arenaRadiusUnits };
  // a charge runs the line over the active window
  if (a.movement === 'charge' && g.shape === 'line') {
    const progress = a.activeSeconds > 0 ? Math.min(1, (ctx.now - attack.activeStartsAt) / a.activeSeconds) : 1;
    b = { ...b, position: lastStandable(sim, blocked, b, g.origin, g.direction, g.lengthUnits * progress) };
  }
  while (b.hitsDone < attack.hitTimes.length && ctx.now >= (attack.hitTimes[b.hitsDone] ?? Infinity)) {
    const i = b.hitsDone;
    if (a.movement === 'leap') {
      if (g.shape === 'zone' && g.centers[0] && canStand(sim, blocked, b, g.centers[0])) b = { ...b, position: { ...g.centers[0] } };
      if (g.shape === 'line') b = { ...b, position: lastStandable(sim, blocked, b, g.origin, g.direction, g.lengthUnits) };
    }
    if (a.movement === 'walk' && g.shape === 'ring') {
      const c = g.centers[Math.min(i, g.centers.length - 1)];
      if (c && canStand(sim, blocked, b, c)) b = { ...b, position: { ...c } };
    }
    const chain = g.shape === 'ring' && g.centers.length > 1 && g.centers.length === attack.hitTimes.length ? i : null;
    for (const p of Object.values(sim.players)) {
      if (p.lifeState !== 'alive' || !inGeometry(p.position, g, BOSS_TARGET_RADIUS_UNITS, arena, chain)) continue;
      if (a.damage > 0 && !(g.shape === 'zone' && g.safe)) sim = hurt(sim, p.id, a.damage, b.id, ctx, events);
      const hitP = sim.players[p.id];
      if (!hitP || hitP.lifeState !== 'alive') continue;
      if (a.status && ctx.now >= hitP.invulnerableUntil) sim = setPlayer(sim, applyAffliction(hitP, a.status, ctx.now, events));
      if (g.shape === 'pull' && ctx.now >= hitP.invulnerableUntil) sim = pull(sim, hitP.id, g.origin, g.pullUnits, blocked, b.id, events);
    }
    if (i === 0) {
      if (a.leavesZone) sim = leaveZones(sim, b, a, g, ctx);
      if (a.summons.length > 0) {
        const r = spawnSummons(sim, blocked, b, a.summons, ctx, events);
        sim = r.sim;
        b = r.boss;
      }
      if (a.summonsEcho) sim = spawnEcho(sim, blocked, b, ctx, events);
    }
    b = { ...b, hitsDone: i + 1 };
  }
  // damage over time during the active window (Ash Storm), once per second
  if (a.damagePerSecond > 0) {
    const k = Math.floor(ctx.now - attack.activeStartsAt);
    const prevK = Math.floor(ctx.prevNow - attack.activeStartsAt);
    if (k > prevK && ctx.now - attack.activeStartsAt >= 1) {
      for (const p of Object.values(sim.players)) {
        if (p.lifeState === 'alive' && inGeometry(p.position, g, BOSS_TARGET_RADIUS_UNITS, arena)) sim = hurt(sim, p.id, a.damagePerSecond, b.id, ctx, events);
      }
    }
  }
  void def;
  return { sim, boss: b };
}

function pull(sim: IslandSim, playerId: string, origin: Vec2, units: number, blocked: IsBlocked, bossId: string, events: SimEvent[]): IslandSim {
  const p = sim.players[playerId];
  if (!p) return sim;
  const d = dist(p.position, origin);
  let left = Math.min(units, Math.max(0, d - PULL_MIN_DISTANCE_UNITS));
  if (left <= 0) return sim;
  const dir = unit({ x: origin.x - p.position.x, y: origin.y - p.position.y });
  let pos = p.position;
  while (left > 0) {
    const step = Math.min(8, left);
    const next = stepPosition(pos, dir, 1, sim.bounds, blocked, step);
    if (next.x === pos.x && next.y === pos.y) break;
    pos = next;
    left -= step;
  }
  events.push({ type: 'player:pulled', playerId, bossEntityId: bossId, position: { ...pos } });
  return setPlayer(sim, { ...p, position: pos, gather: null });
}

function leaveZones(sim: IslandSim, b: SimBoss, a: BossAttackInfo, g: TelegraphGeometry, ctx: BossStepContext): IslandSim {
  const spec = a.leavesZone;
  if (!spec) return sim;
  let serial = sim.nextSerial;
  const zones: SimBossZone[] = [];
  const base = (geometry: SimBossZone['geometry']): SimBossZone => ({
    id: `${sim.islandId}:bosszone:${serial++}`,
    ownerBossEntityId: b.id,
    kind: spec.kind,
    geometry,
    createdAt: ctx.now,
    until: ctx.now + spec.durationSeconds,
    blocksMovement: spec.blocksMovement,
    pulse: null,
    damagePerSecond: spec.damagePerSecond,
    touchDamage: spec.touchDamage,
    touchIntervalSeconds: spec.touchIntervalSeconds,
    status: spec.status,
    burstDamage: 0,
    lastTouchAt: {},
  });
  if (g.shape === 'line' || g.shape === 'pull') zones.push(base({ shape: 'line', origin: g.origin, direction: g.direction, lengthUnits: g.lengthUnits, widthUnits: g.widthUnits }));
  else if (g.shape === 'ring' || g.shape === 'zone') for (const c of g.centers) zones.push(base({ shape: 'circle', center: c, radiusUnits: (spec.radiusTiles ?? a.radiusTiles ?? 1) * TILE }));
  else zones.push(base({ shape: 'circle', center: g.origin, radiusUnits: (spec.radiusTiles ?? 1) * TILE }));
  return { ...sim, nextSerial: serial, bossZones: [...bossZonesOf(sim), ...zones] };
}

/** Summons are ordinary catalogue enemies through the enemy spawn path (`createEnemy`), tagged with zone `boss:<id>` so they never respawn. */
function spawnSummons(sim0: IslandSim, blocked: IsBlocked, b: SimBoss, summons: readonly { enemyId: string; count: number }[], ctx: BossStepContext, events: SimEvent[]): { sim: IslandSim; boss: SimBoss } {
  let sim = sim0;
  const ids: string[] = [];
  for (const s of summons) {
    const info = ctx.content.enemy(s.enemyId);
    if (!info) continue;
    for (let i = 0; i < s.count; i += 1) {
      const at = randomWalkablePoint(sim, blocked, b.position, SUMMON_SCATTER_UNITS, ctx.random, (p) => dist(p, b.arenaCenter) <= b.arenaRadiusUnits);
      if (!at) continue;
      const id = `${sim.islandId}:enemy:${sim.nextSerial}`;
      const enemy = createEnemy({ id, enemyId: s.enemyId, zoneId: `boss:${b.id}`, position: at, info });
      sim = { ...sim, nextSerial: sim.nextSerial + 1, enemies: { ...sim.enemies, [id]: enemy } };
      ids.push(id);
      events.push({ type: 'enemy:spawned', enemyEntityId: id, enemy });
    }
  }
  return { sim, boss: { ...b, summonEntityIds: [...b.summonEntityIds, ...ids] } };
}

/** Warden P3 Echo Call: one random guardian from the echo pool (defeated in this world), 40% health, phase-1 attacks, at most one alive. */
function spawnEcho(sim: IslandSim, blocked: IsBlocked, warden: SimBoss, ctx: BossStepContext, events: SimEvent[]): IslandSim {
  const rules = ctx.bosses.bossRules;
  const alive = Object.values(bossesOf(sim)).filter((x) => x.ownerBossEntityId === warden.id && x.isEcho).length;
  if (alive >= rules.maxEchoesAlive || warden.echoPool.length === 0) return sim;
  const pick = warden.echoPool[Math.floor(ctx.random() * warden.echoPool.length)];
  const def = pick ? ctx.bosses.boss(pick) : undefined;
  if (!def || def.kind !== 'guardian') return sim;
  const at = randomWalkablePoint(sim, blocked, warden.arenaCenter, warden.arenaRadiusUnits * 0.8, ctx.random) ?? warden.position;
  const echo = createSimBoss({ id: `${sim.islandId}:boss:${sim.nextSerial}`, def, position: at, arenaCenter: warden.arenaCenter, arenaRadiusUnits: warden.arenaRadiusUnits, isEcho: true, ownerBossEntityId: warden.id, healthFraction: rules.echoHealthFraction });
  const engaged: SimBoss = { ...echo, ai: 'engaged', engagedAt: ctx.now };
  events.push({ type: 'boss:spawned', boss: bossView(engaged), reason: 'echo' });
  return withBoss({ ...sim, nextSerial: sim.nextSerial + 1 }, engaged);
}

function stepZones(sim0: IslandSim, ctx: BossStepContext, events: SimEvent[]): IslandSim {
  let sim = sim0;
  const now = ctx.now;
  const kept: SimBossZone[] = [];
  for (const z0 of bossZonesOf(sim)) {
    if (now > z0.until) continue;
    let z = z0;
    const bursting = z.pulse ? (now - z.createdAt) % z.pulse.cycleSeconds >= z.pulse.cycleSeconds - z.pulse.burstSeconds : false;
    const burstStart = z.pulse ? z.createdAt + Math.floor((now - z.createdAt) / z.pulse.cycleSeconds) * z.pulse.cycleSeconds + (z.pulse.cycleSeconds - z.pulse.burstSeconds) : 0;
    for (const p of Object.values(sim.players)) {
      if (p.lifeState !== 'alive') continue;
      const g = z.geometry;
      const inside = g.shape === 'line' ? inRect(p.position, g.origin, g.direction, g.lengthUnits, g.widthUnits, BOSS_TARGET_RADIUS_UNITS) : inCircle(p.position, g.center, g.radiusUnits, BOSS_TARGET_RADIUS_UNITS);
      if (!inside) continue;
      const last = z.lastTouchAt[p.id] ?? -Infinity;
      if (z.pulse) {
        if (bursting && last < burstStart) {
          sim = hurt(sim, p.id, z.burstDamage, z.id, ctx, events);
          z = { ...z, lastTouchAt: { ...z.lastTouchAt, [p.id]: now } };
        }
        continue;
      }
      if (z.touchDamage > 0 && now - last >= z.touchIntervalSeconds) {
        sim = hurt(sim, p.id, z.touchDamage, z.id, ctx, events);
        z = { ...z, lastTouchAt: { ...z.lastTouchAt, [p.id]: now } };
      }
      if (z.damagePerSecond > 0 && Math.floor(now) > Math.floor(ctx.prevNow)) sim = hurt(sim, p.id, z.damagePerSecond, z.id, ctx, events);
      const after = sim.players[p.id];
      if (z.status && after && after.lifeState === 'alive') sim = setPlayer(sim, applyAffliction(after, z.status, now, events));
    }
    kept.push(z);
  }
  return { ...sim, bossZones: kept };
}

/* ------------------------------------------------------------------------------------------------ damage, phases, reset, defeat */

/** Damage a player's swing does (same formula as `resolvePlayerAttack`). */
export function playerMeleeDamage(player: SimPlayer, content: SimContent): number {
  const weapon = findBestWeapon(player.inventory, (id) => content.item(id));
  const multiplier = content.character(player.characterId)?.meleeDamageMultiplier ?? 1;
  return Math.round((weapon?.damage ?? UNARMED_DAMAGE) * multiplier);
}

/** Bosses inside a player's swing arc (hidden bosses cannot be hit). */
export function bossesInSwing(sim: IslandSim, player: SimPlayer): SimBoss[] {
  const dir = facingVector(player.facing);
  return Object.values(bossesOf(sim)).filter((b) => b.ai !== 'hidden' && b.ai !== 'dead' && inArc(player.position, dir, b.position, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS, BOSS_HIT_RADIUS_UNITS));
}

export interface BossHitContext {
  content: SimContent;
  bosses: BossContent;
  random: () => number;
  isBlocked: IsBlocked;
  now: number;
}

/** Applies a player hit to a boss: damage, phase change with stagger and on-entry summons and vents, or defeat. */
export function damageBoss(sim0: IslandSim, bossEntityId: string, amount: number, byPlayerId: string, ctx: BossHitContext, events: SimEvent[]): IslandSim {
  const b0 = bossesOf(sim0)[bossEntityId];
  const def = b0 ? ctx.bosses.boss(b0.bossId) : undefined;
  if (!b0 || !def || amount <= 0 || b0.ai === 'hidden' || b0.ai === 'dead') return sim0;
  const health = Math.max(0, b0.health - amount);
  let b: SimBoss = { ...b0, health, damageByPlayer: { ...b0.damageByPlayer, [byPlayerId]: (b0.damageByPlayer[byPlayerId] ?? 0) + Math.min(amount, b0.health) } };
  events.push({ type: 'boss:damaged', bossEntityId: b.id, amount, byPlayerId, health });
  if (health <= 0) return defeatBoss(withBoss(sim0, b), b.id, byPlayerId, ctx, events);
  let sim = sim0;
  const target = b.isEcho ? 0 : targetPhase(def, health / b.maxHealth);
  if (target > b.phase) {
    const blocked = zoneBlocker(sim, ctx.isBlocked);
    const stepCtx = { ...ctx, prevNow: ctx.now, dt: 0, settleDeath: (s: IslandSim, p: SimPlayer) => ({ next: s, p }) };
    for (let k = b.phase + 1; k <= target; k += 1) {
      const phase = def.phases[k];
      if (!phase) continue;
      if (phase.summons.length > 0) {
        const r = spawnSummons(sim, blocked, b, phase.summons, stepCtx, events);
        sim = r.sim;
        b = r.boss;
      }
      if (phase.ventZones > 0) sim = openVents(sim, blocked, b, phase.ventZones, ctx);
    }
    const stagger = def.phases[target]?.staggerSeconds ?? 2;
    b = { ...b, phase: target, ai: 'stagger', stateUntil: ctx.now + stagger, attack: null, pendingAttackId: null, hitsDone: 0 };
    events.push({ type: 'boss:phase', bossEntityId: b.id, bossId: b.bossId, phase: target, phaseCount: b.phaseCount, staggerUntil: ctx.now + stagger });
  }
  return withBoss(sim, b);
}

/** Highest phase whose threshold the health fraction has reached (05 §13: 50%, or 66% and 33%). */
export function targetPhase(def: BossInfo, fraction: number): number {
  let phase = 0;
  def.phases.forEach((p, i) => {
    if (i > 0 && fraction <= p.healthFraction) phase = i;
  });
  return phase;
}

function openVents(sim: IslandSim, blocked: IsBlocked, b: SimBoss, count: number, ctx: BossHitContext): IslandSim {
  let serial = sim.nextSerial;
  const zones: SimBossZone[] = [];
  const radius = EMBER_VENT.radiusTiles * TILE;
  for (let i = 0; i < count; i += 1) {
    const at = randomWalkablePoint(sim, blocked, b.arenaCenter, b.arenaRadiusUnits - radius, ctx.random);
    if (!at) continue;
    zones.push({
      id: `${sim.islandId}:bosszone:${serial++}`,
      ownerBossEntityId: b.id,
      kind: 'ember_vent',
      geometry: { shape: 'circle', center: at, radiusUnits: radius },
      createdAt: ctx.now,
      until: ctx.now + FIGHT_LONG_SECONDS,
      blocksMovement: false,
      pulse: { cycleSeconds: EMBER_VENT.cycleSeconds, telegraphSeconds: EMBER_VENT.telegraphSeconds, burstSeconds: EMBER_VENT.burstSeconds },
      damagePerSecond: 0,
      touchDamage: 0,
      touchIntervalSeconds: EMBER_VENT.cycleSeconds,
      status: null,
      burstDamage: EMBER_VENT.damage,
      lastTouchAt: {},
    });
  }
  return { ...sim, nextSerial: serial, bossZones: [...bossZonesOf(sim), ...zones] };
}

/** Full health, phase 0, back to the arena centre; its summons, echoes and zones are removed (05 §13, D5). */
export function resetBoss(sim0: IslandSim, bossEntityId: string, events: SimEvent[]): IslandSim {
  const b = bossesOf(sim0)[bossEntityId];
  if (!b) return sim0;
  if (b.isEcho) {
    events.push({ type: 'boss:reset', bossEntityId: b.id, bossId: b.bossId });
    return removeBoss(sim0, b.id);
  }
  const sim = removeBoss(sim0, b.id);
  const fresh: SimBoss = {
    ...b,
    position: { ...b.arenaCenter },
    health: b.baseMaxHealth,
    maxHealth: b.baseMaxHealth,
    healthScaled: false,
    phase: 0,
    ai: 'idle',
    stateUntil: 0,
    attack: null,
    targetPlayerId: null,
    attackReadyAt: {},
    engagedAt: null,
    emptySince: null,
    summonEntityIds: [],
    damageByPlayer: {},
    pendingAttackId: null,
    hitsDone: 0,
  };
  events.push({ type: 'boss:reset', bossEntityId: b.id, bossId: b.bossId });
  return withBoss(sim, fresh);
}

/** Loot cache lifetime for boss drops (same as enemy loot). */
const LOOT_SECONDS = BALANCE.death.cacheLifetimeSeconds;

function defeatBoss(sim0: IslandSim, bossEntityId: string, byPlayerId: string | null, ctx: BossHitContext, events: SimEvent[]): IslandSim {
  const b = bossesOf(sim0)[bossEntityId];
  const def = b ? ctx.bosses.boss(b.bossId) : undefined;
  if (!b || !def) return sim0;
  const drops: ItemStack[] = b.isEcho ? [] : [...rollDrops(def.drops, ctx.random), ...b.extraDrops.map((d) => ({ ...d }))];
  const firstKill = !b.isEcho && b.relicGrant !== null;
  if (firstKill && b.relicGrant) drops.unshift({ itemId: b.relicGrant, quantity: 1 });
  // summons outlive their boss as ordinary enemies; zones and echoes go
  let sim = removeBoss(sim0, b.id, { keepSummons: true });
  events.push({ type: 'boss:defeated', bossEntityId: b.id, bossId: b.bossId, kind: b.kind, islandId: sim.islandId, isEcho: b.isEcho, relicItemId: firstKill ? b.relicGrant : null, firstKill, byPlayerId, position: { ...b.position }, drops });
  if (drops.length > 0) {
    const cacheId = `${sim.islandId}:loot:${sim.nextSerial}`;
    const cache = { id: cacheId, ownerPlayerId: byPlayerId ?? '', position: { ...b.position }, items: drops, expiresAt: ctx.now + LOOT_SECONDS, recovered: false };
    sim = { ...sim, nextSerial: sim.nextSerial + 1, deathCaches: { ...sim.deathCaches, [cacheId]: cache } };
    events.push({ type: 'cache:created', cache });
  }
  return sim;
}

/** The public view of a boss (what snapshots, deltas and `boss:spawned` carry). */
export function bossView(b: SimBoss): import('./boss-state').BossView {
  return {
    id: b.id,
    bossId: b.bossId,
    kind: b.kind,
    position: b.position,
    facing: b.facing,
    health: b.health,
    maxHealth: b.maxHealth,
    phase: b.phase,
    phaseCount: b.phaseCount,
    ai: b.ai,
    stateUntil: b.stateUntil,
    isEcho: b.isEcho,
    arenaCenter: b.arenaCenter,
    arenaRadiusUnits: b.arenaRadiusUnits,
    attack: b.attack,
    targetPlayerId: b.targetPlayerId,
    healthScaled: b.healthScaled,
  };
}

/** Arenas of engaged final bosses: enemy zones and hazards inside are suppressed for the fight (D6). */
export function suppressedArenas(sim: IslandSim): { center: Vec2; radiusUnits: number }[] {
  return Object.values(bossesOf(sim))
    .filter((b) => b.kind === 'final' && !b.isEcho && b.ai !== 'idle')
    .map((b) => ({ center: b.arenaCenter, radiusUnits: b.arenaRadiusUnits }));
}
