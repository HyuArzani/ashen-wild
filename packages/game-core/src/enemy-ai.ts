import { facingVector, HIT_STAGGER_SECONDS, inArc } from './combat';
import { BALANCE } from './constants';
import type { Vec2 } from './ids';
import { facingFromVector, stepPosition, worldToTile } from './movement';
import type { EnemyInfo, SimContent } from './sim/content';
import type { EnemyAttackKind, EnemyZoneSim, IslandSim, SimEnemy, SimEvent, SimPlayer } from './sim/state';

/**
 * Deterministic enemy state machine (02_GDD §10):
 * Idle/Patrol → Detect → Telegraph → Attack → Recovery → Return/Leash → Dead.
 * Three behaviours from 05_GAME_DATA §7: charger, lunger, guardian.
 * Pure; one call to `stepEnemy` advances one enemy by one tick.
 */

/** ASSUMPTION: enemy body radius for contact hits. */
export const ENEMY_RADIUS_UNITS = 14;
/** ASSUMPTION: player body radius for contact hits. */
export const PLAYER_HIT_RADIUS_UNITS = 14;
/** ASSUMPTION: distance a charge travels. */
export const CHARGE_DISTANCE_UNITS = 220;
/** ASSUMPTION: charge speed relative to the enemy's move speed. */
export const CHARGE_SPEED_MULTIPLIER = 3;
/** ASSUMPTION: distance a lunge travels. */
export const LUNGE_DISTANCE_UNITS = 70;
/** ASSUMPTION: lunge speed relative to the enemy's move speed. */
export const LUNGE_SPEED_MULTIPLIER = 2.5;
/** ASSUMPTION: ground slam radius. */
export const SLAM_RADIUS_UNITS = 70;
/** ASSUMPTION: sweep reach. */
export const SWEEP_RANGE_UNITS = 80;
/** ASSUMPTION: total sweep arc centred on the attack direction. */
export const SWEEP_ARC_RADIANS = Math.PI;
/** ASSUMPTION: seconds a lunger runs from its target after dropping below its retreat threshold. */
export const RETREAT_SECONDS = 4;
/** ASSUMPTION: retreat speed relative to move speed. */
export const RETREAT_SPEED_MULTIPLIER = 1.3;
/** ASSUMPTION: patrol targets are picked within this distance of the leash origin. */
export const PATROL_RADIUS_UNITS = 96;
/** ASSUMPTION: idle pause between patrol legs. */
export const PATROL_IDLE_SECONDS = 2;
/** ASSUMPTION: a patrol leg is abandoned after this long. */
export const PATROL_MAX_SECONDS = 6;
/** ASSUMPTION: a patrol target counts as reached inside this distance. */
export const PATROL_ARRIVE_UNITS = 6;
/** ASSUMPTION: the leash origin counts as reached inside this distance. */
export const RETURN_ARRIVE_UNITS = 8;
/** ASSUMPTION: slam and sweep active window after the telegraph. */
export const GUARDIAN_ATTACK_SECONDS = 0.15;
/** ASSUMPTION: recovery multiplier for a charger whose charge landed nothing ("vulnerable after missing"). */
export const MISS_RECOVERY_MULTIPLIER = 2;
/** ASSUMPTION: random spawn point attempts before falling back to the zone centre. */
export const SPAWN_ATTEMPTS = 12;
/** Finite sentinel for "never hit". */
export const NEVER_HIT_AT = -1e9;

export interface EnemyStepContext {
  info: EnemyInfo;
  players: Record<string, SimPlayer>;
  now: number;
  dt: number;
  random: () => number;
  isBlocked: (tx: number, ty: number) => boolean;
  bounds: { widthTiles: number; heightTiles: number };
}

export interface EnemyHit {
  playerId: string;
  amount: number;
}

export interface EnemyStep {
  enemy: SimEnemy;
  hits: EnemyHit[];
  events: SimEvent[];
}

export function createEnemy(args: { id: string; enemyId: string; zoneId: string; position: Vec2; info: EnemyInfo }): SimEnemy {
  const { id, enemyId, zoneId, position, info } = args;
  return {
    id,
    enemyId,
    zoneId,
    position: { x: position.x, y: position.y },
    facing: 's',
    health: info.health,
    ai: 'idle',
    targetPlayerId: null,
    leashOrigin: { x: position.x, y: position.y },
    stateUntil: 0,
    attackReadyAt: 0,
    attack: null,
    attackDir: { x: 0, y: 0 },
    attackLanded: false,
    attackOrigin: { x: position.x, y: position.y },
    respawnAt: null,
    lastHitAt: NEVER_HIT_AT,
    patrolTarget: null,
  };
}

const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
function unit(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  return len === 0 ? { x: 0, y: 0 } : { x: v.x / len, y: v.y / len };
}

/** Moves along `dir` at `speed`; speeds above the balance cap are applied by scaling dt. */
function moveAlong(pos: Vec2, dir: Vec2, speed: number, dt: number, ctx: EnemyStepContext): Vec2 {
  const capped = Math.min(speed, BALANCE.movement.speedUnitsPerSecond);
  if (capped <= 0) return pos;
  return stepPosition(pos, unit(dir), dt * (speed / capped), ctx.bounds, ctx.isBlocked, capped);
}

/** Moves toward `target` without overshooting it. */
function moveToward(pos: Vec2, target: Vec2, speed: number, dt: number, ctx: EnemyStepContext): Vec2 {
  const dist = distance(pos, target);
  if (dist === 0) return pos;
  const maxStep = speed * dt;
  const effectiveDt = dist < maxStep ? dt * (dist / maxStep) : dt;
  return moveAlong(pos, sub(target, pos), speed, effectiveDt, ctx);
}

function moved(e: SimEnemy, position: Vec2): SimEnemy {
  return { ...e, position, facing: facingFromVector(sub(position, e.position), e.facing) };
}

const alivePlayers = (ctx: EnemyStepContext): SimPlayer[] => Object.values(ctx.players).filter((p) => p.lifeState === 'alive');

function liveTarget(e: SimEnemy, ctx: EnemyStepContext): SimPlayer | null {
  if (!e.targetPlayerId) return null;
  const p = ctx.players[e.targetPlayerId];
  return p && p.lifeState === 'alive' ? p : null;
}

function nearestPlayerWithin(e: SimEnemy, ctx: EnemyStepContext, range: number): SimPlayer | null {
  let best: SimPlayer | null = null;
  let bestDist = range;
  for (const p of alivePlayers(ctx)) {
    const d = distance(e.position, p.position);
    if (d <= bestDist) {
      best = p;
      bestDist = d;
    }
  }
  return best;
}

const toReturn = (e: SimEnemy): SimEnemy => ({ ...e, ai: 'return', attack: null, stateUntil: 0 });
const toIdle = (e: SimEnemy, now: number): SimEnemy => ({ ...e, ai: 'idle', patrolTarget: null, stateUntil: now + PATROL_IDLE_SECONDS });

function chooseAttack(info: EnemyInfo, distToTarget: number): EnemyAttackKind {
  switch (info.behavior) {
    case 'charger':
      return 'charge';
    case 'lunger':
      return 'lunge';
    case 'guardian':
      return distToTarget <= SLAM_RADIUS_UNITS ? 'slam' : 'sweep';
  }
}

function attackDurationSeconds(info: EnemyInfo, attack: EnemyAttackKind): number {
  switch (attack) {
    case 'charge':
      return CHARGE_DISTANCE_UNITS / (info.moveSpeed * CHARGE_SPEED_MULTIPLIER);
    case 'lunge':
      return LUNGE_DISTANCE_UNITS / (info.moveSpeed * LUNGE_SPEED_MULTIPLIER);
    case 'slam':
    case 'sweep':
      return GUARDIAN_ATTACK_SECONDS;
  }
}

function stepIdle(e: SimEnemy, ctx: EnemyStepContext): SimEnemy {
  const target = nearestPlayerWithin(e, ctx, ctx.info.detectRangeUnits);
  if (target) return { ...e, ai: 'detect', targetPlayerId: target.id, patrolTarget: null };
  if (ctx.now < e.stateUntil) return e;
  const angle = ctx.random() * Math.PI * 2;
  const r = ctx.random() * PATROL_RADIUS_UNITS;
  const patrolTarget = { x: e.leashOrigin.x + Math.cos(angle) * r, y: e.leashOrigin.y + Math.sin(angle) * r };
  return { ...e, ai: 'patrol', patrolTarget, stateUntil: ctx.now + PATROL_MAX_SECONDS };
}

function stepPatrol(e: SimEnemy, ctx: EnemyStepContext): SimEnemy {
  const target = nearestPlayerWithin(e, ctx, ctx.info.detectRangeUnits);
  if (target) return { ...e, ai: 'detect', targetPlayerId: target.id, patrolTarget: null };
  if (!e.patrolTarget || ctx.now >= e.stateUntil || distance(e.position, e.patrolTarget) <= PATROL_ARRIVE_UNITS) return toIdle(e, ctx.now);
  return moved(e, moveToward(e.position, e.patrolTarget, ctx.info.moveSpeed, ctx.dt, ctx));
}

function stepDetect(e: SimEnemy, ctx: EnemyStepContext): { enemy: SimEnemy; events: SimEvent[] } {
  const { info, now } = ctx;
  const target = liveTarget(e, ctx);
  if (!target) return { enemy: toReturn(e), events: [] };
  const dist = distance(e.position, target.position);
  if (dist > info.detectRangeUnits * 1.5 || distance(e.position, e.leashOrigin) > info.leashRangeUnits) return { enemy: toReturn(e), events: [] };
  if (now < e.lastHitAt + HIT_STAGGER_SECONDS) return { enemy: e, events: [] };
  if (dist <= info.attackRangeUnits) {
    if (now < e.attackReadyAt) return { enemy: e, events: [] };
    const attack = chooseAttack(info, dist);
    const attackDir = dist > 0 ? unit(sub(target.position, e.position)) : facingVector(e.facing);
    return {
      enemy: { ...e, ai: 'telegraph', attack, attackDir, attackOrigin: e.position, attackLanded: false, stateUntil: now + info.telegraphSeconds, facing: facingFromVector(attackDir, e.facing) },
      events: [{ type: 'enemy:telegraph', enemyEntityId: e.id, attack, durationSeconds: info.telegraphSeconds }],
    };
  }
  return { enemy: moved(e, moveToward(e.position, target.position, info.moveSpeed, ctx.dt, ctx)), events: [] };
}

function stepTelegraph(e: SimEnemy, ctx: EnemyStepContext): { enemy: SimEnemy; events: SimEvent[] } {
  const held = { ...e, facing: facingFromVector(e.attackDir, e.facing) };
  if (ctx.now < e.stateUntil || !e.attack) return { enemy: held, events: [] };
  return {
    enemy: { ...held, ai: 'attack', attackOrigin: e.position, attackLanded: false, stateUntil: ctx.now + attackDurationSeconds(ctx.info, e.attack) },
    events: [{ type: 'enemy:attack', enemyEntityId: e.id, attack: e.attack }],
  };
}

function stepAttack(e: SimEnemy, ctx: EnemyStepContext): { enemy: SimEnemy; hits: EnemyHit[] } {
  const { info, now } = ctx;
  const hits: EnemyHit[] = [];
  let next = e;
  let windowOver = now >= e.stateUntil;
  if (e.attack === 'charge' || e.attack === 'lunge') {
    const multiplier = e.attack === 'charge' ? CHARGE_SPEED_MULTIPLIER : LUNGE_SPEED_MULTIPLIER;
    const burstDistance = e.attack === 'charge' ? CHARGE_DISTANCE_UNITS : LUNGE_DISTANCE_UNITS;
    const speed = info.moveSpeed * multiplier;
    // Clamp the last step so the burst never travels past its distance, whatever the tick size.
    const remaining = burstDistance - distance(e.attackOrigin, e.position);
    const dt = Math.max(0, Math.min(ctx.dt, remaining / speed));
    const position = dt > 0 ? moveAlong(e.position, e.attackDir, speed, dt, ctx) : e.position;
    if (position.x === e.position.x && position.y === e.position.y) windowOver = true; // blocked or distance spent: stop early
    next = { ...e, position };
    if (!e.attackLanded) {
      const contact = alivePlayers(ctx).find((p) => distance(position, p.position) <= ENEMY_RADIUS_UNITS + PLAYER_HIT_RADIUS_UNITS);
      if (contact) {
        hits.push({ playerId: contact.id, amount: info.damage });
        next = { ...next, attackLanded: true };
      }
    }
  } else if (windowOver && (e.attack === 'slam' || e.attack === 'sweep')) {
    for (const p of alivePlayers(ctx)) {
      const hit = e.attack === 'slam' ? distance(e.position, p.position) <= SLAM_RADIUS_UNITS : inArc(e.position, e.attackDir, p.position, SWEEP_RANGE_UNITS, SWEEP_ARC_RADIANS, PLAYER_HIT_RADIUS_UNITS);
      if (hit) hits.push({ playerId: p.id, amount: info.damage });
    }
    if (hits.length > 0) next = { ...next, attackLanded: true };
  }
  if (!windowOver) return { enemy: next, hits };
  const missed = info.behavior === 'charger' && !next.attackLanded;
  return {
    enemy: { ...next, ai: 'recovery', attack: null, stateUntil: now + info.recoverySeconds * (missed ? MISS_RECOVERY_MULTIPLIER : 1), attackReadyAt: now + info.attackCooldownSeconds },
    hits,
  };
}

function stepRecovery(e: SimEnemy, ctx: EnemyStepContext): SimEnemy {
  if (ctx.now < e.stateUntil) return e;
  return liveTarget(e, ctx) ? { ...e, ai: 'detect' } : toReturn(e);
}

function stepReturn(e: SimEnemy, ctx: EnemyStepContext): SimEnemy {
  const { info, now } = ctx;
  if (now < e.stateUntil) {
    // Retreating: run from the target (or toward home when the target is gone).
    const target = liveTarget(e, ctx);
    const away = target ? sub(e.position, target.position) : sub(e.leashOrigin, e.position);
    return moved(e, moveAlong(e.position, away, info.moveSpeed * RETREAT_SPEED_MULTIPLIER, ctx.dt, ctx));
  }
  if (distance(e.position, e.leashOrigin) <= RETURN_ARRIVE_UNITS) {
    return { ...toIdle(e, now), targetPlayerId: null, health: info.health, attack: null };
  }
  return moved(e, moveToward(e.position, e.leashOrigin, info.moveSpeed, ctx.dt, ctx));
}

/** Advances one enemy by one tick. Dead enemies are untouched; respawn is the caller's job. */
export function stepEnemy(enemy: SimEnemy, ctx: EnemyStepContext): EnemyStep {
  if (enemy.ai === 'dead') return { enemy, hits: [], events: [] };
  const { info, now } = ctx;
  const events: SimEvent[] = [];
  let e = enemy;
  if (info.behavior === 'lunger' && info.retreatBelowHealthFraction !== null && e.health < info.retreatBelowHealthFraction * info.health && (e.ai === 'detect' || e.ai === 'recovery')) {
    e = { ...e, ai: 'return', attack: null, stateUntil: now + RETREAT_SECONDS };
    events.push({ type: 'enemy:retreat', enemyEntityId: e.id });
  }
  switch (e.ai) {
    case 'idle':
      return { enemy: stepIdle(e, ctx), hits: [], events };
    case 'patrol':
      return { enemy: stepPatrol(e, ctx), hits: [], events };
    case 'detect': {
      const r = stepDetect(e, ctx);
      return { enemy: r.enemy, hits: [], events: [...events, ...r.events] };
    }
    case 'telegraph': {
      const r = stepTelegraph(e, ctx);
      return { enemy: r.enemy, hits: [], events: [...events, ...r.events] };
    }
    case 'attack': {
      const r = stepAttack(e, ctx);
      return { enemy: r.enemy, hits: r.hits, events };
    }
    case 'recovery':
      return { enemy: stepRecovery(e, ctx), hits: [], events };
    case 'return':
      return { enemy: stepReturn(e, ctx), hits: [], events };
    case 'dead':
      return { enemy: e, hits: [], events };
  }
}

function randomPointInZone(zone: EnemyZoneSim, random: () => number, isBlocked: (tx: number, ty: number) => boolean): Vec2 {
  for (let i = 0; i < SPAWN_ATTEMPTS; i++) {
    const angle = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * zone.radiusUnits;
    const p = { x: zone.center.x + Math.cos(angle) * r, y: zone.center.y + Math.sin(angle) * r };
    if (!isBlocked(worldToTile(p.x), worldToTile(p.y))) return p;
  }
  return { x: zone.center.x, y: zone.center.y };
}

/** Populates every zone that has no enemy records yet; already-populated zones (living or awaiting respawn) are left alone. */
export function spawnEnemiesForZones(args: { sim: IslandSim; content: SimContent; random: () => number; isBlocked: (tx: number, ty: number) => boolean }): IslandSim {
  const { sim, content, random, isBlocked } = args;
  let enemies = sim.enemies;
  let nextSerial = sim.nextSerial;
  for (const zone of sim.zones) {
    if (Object.values(enemies).some((e) => e.zoneId === zone.id)) continue;
    const info = content.enemy(zone.enemyId);
    if (!info) continue;
    for (let i = 0; i < zone.count; i++) {
      const id = `${sim.islandId}:enemy:${nextSerial}`;
      nextSerial += 1;
      enemies = { ...enemies, [id]: createEnemy({ id, enemyId: zone.enemyId, zoneId: zone.id, position: randomPointInZone(zone, random, isBlocked), info }) };
    }
  }
  return nextSerial === sim.nextSerial ? sim : { ...sim, enemies, nextSerial };
}

/** Recreates dead enemies whose respawn timer has elapsed at a fresh point in their zone. */
export function respawnDeadEnemies(args: { sim: IslandSim; content: SimContent; now: number; random: () => number; isBlocked: (tx: number, ty: number) => boolean }): { sim: IslandSim; events: SimEvent[] } {
  const { sim, content, now, random, isBlocked } = args;
  const events: SimEvent[] = [];
  let enemies = sim.enemies;
  for (const [id, e] of Object.entries(sim.enemies)) {
    if (e.ai !== 'dead' || e.respawnAt === null || now < e.respawnAt) continue;
    const zone = sim.zones.find((z) => z.id === e.zoneId);
    const info = content.enemy(e.enemyId);
    if (!zone || !info) continue;
    const fresh = createEnemy({ id, enemyId: e.enemyId, zoneId: e.zoneId, position: randomPointInZone(zone, random, isBlocked), info });
    enemies = { ...enemies, [id]: fresh };
    events.push({ type: 'enemy:spawned', enemyEntityId: id, enemy: fresh });
  }
  return { sim: events.length === 0 ? sim : { ...sim, enemies }, events };
}
