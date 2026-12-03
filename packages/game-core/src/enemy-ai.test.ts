import { describe, expect, it } from 'vitest';
import {
  CHARGE_DISTANCE_UNITS,
  createEnemy,
  ENEMY_RADIUS_UNITS,
  MISS_RECOVERY_MULTIPLIER,
  PLAYER_HIT_RADIUS_UNITS,
  RETREAT_SECONDS,
  respawnDeadEnemies,
  SLAM_RADIUS_UNITS,
  spawnEnemiesForZones,
  stepEnemy,
  type EnemyHit,
  type EnemyStepContext,
} from './enemy-ai';
import type { Vec2 } from './ids';
import { createInventory } from './inventory';
import type { EnemyInfo, SimContent } from './sim/content';
import type { IslandSim, SimEnemy, SimEvent, SimPlayer } from './sim/state';

const enemyInfos: Record<string, EnemyInfo> = {
  bramble_boar: { id: 'bramble_boar', behavior: 'charger', health: 65, damage: 16, moveSpeed: 120, detectRangeUnits: 260, attackRangeUnits: 200, attackCooldownSeconds: 2.5, telegraphSeconds: 0.6, recoverySeconds: 0.8, leashRangeUnits: 400, retreatBelowHealthFraction: null, drops: [{ itemId: 'raw_meat', min: 1, max: 2, chance: 1 }], skillPointsOnFirstKill: 1 },
  gloam_mite: { id: 'gloam_mite', behavior: 'lunger', health: 28, damage: 8, moveSpeed: 150, detectRangeUnits: 200, attackRangeUnits: 60, attackCooldownSeconds: 1.2, telegraphSeconds: 0.3, recoverySeconds: 0.4, leashRangeUnits: 300, retreatBelowHealthFraction: 0.3, drops: [{ itemId: 'plant_fiber', min: 1, max: 2, chance: 1 }], skillPointsOnFirstKill: 1 },
  hollow_sentinel: { id: 'hollow_sentinel', behavior: 'guardian', health: 180, damage: 22, moveSpeed: 60, detectRangeUnits: 180, attackRangeUnits: 80, attackCooldownSeconds: 3, telegraphSeconds: 1, recoverySeconds: 1.2, leashRangeUnits: 250, retreatBelowHealthFraction: null, drops: [{ itemId: 'ancient_shard', min: 1, max: 1, chance: 1 }], skillPointsOnFirstKill: 2 },
};

const info = (id: string): EnemyInfo => {
  const i = enemyInfos[id];
  if (!i) throw new Error(id);
  return i;
};

const content: SimContent = {
  item: () => undefined,
  node: () => undefined,
  recipe: () => undefined,
  recipes: () => [],
  structure: () => undefined,
  enemy: (id) => enemyInfos[id],
  character: () => undefined,
  milestone: () => undefined,
  skill: () => undefined,
};

function makePlayer(overrides: Partial<SimPlayer> = {}): SimPlayer {
  return {
    id: 'p1',
    userId: 'u1',
    characterId: 'rowan',
    displayName: 'Ash',
    islandId: 'isle',
    position: { x: 500, y: 500 },
    facing: 'e',
    vitals: { health: 100, hunger: 100, stamina: 100 },
    lifeState: 'alive',
    inventory: createInventory(6, 3),
    equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [],
    unlockedSkillIds: [],
    skillPoints: 0,
    respawnPoint: { islandId: 'isle', position: { x: 500, y: 500 } },
    checkpoint: { islandId: 'isle', kind: 'spawn', entityId: null },
    deathCacheIds: [],
    milestoneIds: [],
    discoveredItemIds: [],
    discoveredPoiIds: [],
    attackReadyAt: 0,
    dodgeUntil: 0,
    invulnerableUntil: 0,
    abilityReadyAt: 0,
    quickHarvestUntil: 0,
    gather: null,
    respawnAt: null,
    starvingSeconds: 0,
    lastDamagedAt: -1e9,
    ...overrides,
  };
}

function makeEnemy(id: string, enemyId: string, position: Vec2, overrides: Partial<SimEnemy> = {}): SimEnemy {
  return { ...createEnemy({ id, enemyId, zoneId: 'z1', position, info: info(enemyId) }), ...overrides };
}

const DT = 0.05;
const half = () => 0.5;
const open = () => false;
const bounds = { widthTiles: 100, heightTiles: 100 };

const ctx = (enemyId: string, players: SimPlayer[], now: number, overrides: Partial<EnemyStepContext> = {}): EnemyStepContext => ({
  info: info(enemyId),
  players: Object.fromEntries(players.map((p) => [p.id, p])),
  now,
  dt: DT,
  random: half,
  isBlocked: open,
  bounds,
  ...overrides,
});

interface Run {
  enemy: SimEnemy;
  hits: EnemyHit[];
  events: SimEvent[];
  now: number;
  ticks: number;
}

/** Steps the enemy with dt = 0.05 until `until` holds or `maxTicks` elapse. Players may change per tick. */
function run(enemy: SimEnemy, players: SimPlayer[] | ((tick: number) => SimPlayer[]), maxTicks: number, until?: (e: SimEnemy, r: Run) => boolean, start = 0): Run {
  const r: Run = { enemy, hits: [], events: [], now: start, ticks: 0 };
  for (let i = 0; i < maxTicks; i++) {
    r.now += DT;
    r.ticks += 1;
    const step = stepEnemy(r.enemy, ctx(enemy.enemyId, typeof players === 'function' ? players(i) : players, r.now));
    r.enemy = step.enemy;
    r.hits.push(...step.hits);
    r.events.push(...step.events);
    if (until?.(r.enemy, r)) break;
  }
  return r;
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const at = (x: number, y: number, id = 'p1') => makePlayer({ id, position: { x, y } });

describe('createEnemy', () => {
  it('builds an idle enemy at full health leashed to its spawn point', () => {
    const e = createEnemy({ id: 'e1', enemyId: 'bramble_boar', zoneId: 'z1', position: { x: 100, y: 200 }, info: info('bramble_boar') });
    expect(e).toMatchObject({ id: 'e1', enemyId: 'bramble_boar', zoneId: 'z1', ai: 'idle', health: 65, facing: 's', attack: null, attackLanded: false, targetPlayerId: null, patrolTarget: null, respawnAt: null, stateUntil: 0, attackReadyAt: 0 });
    expect(e.leashOrigin).toEqual({ x: 100, y: 200 });
    expect(e.attackOrigin).toEqual({ x: 100, y: 200 });
    expect(e.leashOrigin).not.toBe(e.position);
    expect(Number.isFinite(e.lastHitAt)).toBe(true);
  });
});

describe('detection and patrol', () => {
  it('goes idle -> detect when a living player enters detect range, and ignores dead or distant players', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 });
    const near = stepEnemy(boar, ctx('bramble_boar', [at(700, 500)], DT));
    expect(near.enemy).toMatchObject({ ai: 'detect', targetPlayerId: 'p1' });
    expect(boar.ai).toBe('idle');
    const far = stepEnemy(boar, ctx('bramble_boar', [at(800, 500)], DT));
    expect(far.enemy.ai).toBe('patrol');
    const dead = stepEnemy(boar, ctx('bramble_boar', [makePlayer({ position: { x: 600, y: 500 }, lifeState: 'dead' })], DT));
    expect(dead.enemy.ai).toBe('patrol');
  });

  it('patrols around the leash origin and returns to idle on arrival', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 });
    const r = run(boar, [], 200, (e, s) => e.ai === 'idle' && s.ticks > 1);
    expect(r.enemy.ai).toBe('idle');
    expect(r.ticks).toBeGreaterThan(1);
    expect(dist(r.enemy.position, r.enemy.leashOrigin)).toBeLessThanOrEqual(96);
  });

  it('closes toward the target in detect and leaves for return when past the leash', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 }, { ai: 'detect', targetPlayerId: 'p1' });
    const closer = stepEnemy(boar, ctx('bramble_boar', [at(740, 500)], DT)).enemy;
    expect(closer.position.x).toBeCloseTo(506);
    expect(closer.facing).toBe('e');
    const strayed = makeEnemy('e1', 'bramble_boar', { x: 950, y: 500 }, { ai: 'detect', targetPlayerId: 'p1', leashOrigin: { x: 500, y: 500 } });
    expect(stepEnemy(strayed, ctx('bramble_boar', [at(1000, 500)], DT)).enemy.ai).toBe('return');
    const lost = stepEnemy(boar, ctx('bramble_boar', [], DT)).enemy;
    expect(lost.ai).toBe('return');
  });
});

describe('charger (bramble boar)', () => {
  it('telegraphs before attacking, lands nothing during the telegraph, and a charge through the player hits exactly once', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 });
    const player = at(620, 500);
    const toAttack = run(boar, [player], 100, (e) => e.ai === 'attack');
    expect(toAttack.enemy.ai).toBe('attack');
    expect(toAttack.hits).toEqual([]);
    const tele = toAttack.events.findIndex((e) => e.type === 'enemy:telegraph');
    const atk = toAttack.events.findIndex((e) => e.type === 'enemy:attack');
    expect(tele).toBeGreaterThanOrEqual(0);
    expect(atk).toBeGreaterThan(tele);
    expect(toAttack.events[tele]).toEqual({ type: 'enemy:telegraph', enemyEntityId: 'e1', attack: 'charge', durationSeconds: 0.6 });
    expect(toAttack.enemy.attackDir).toEqual({ x: 1, y: 0 });

    const charged = run(toAttack.enemy, [player], 100, (e) => e.ai === 'recovery', toAttack.now);
    expect(charged.enemy.ai).toBe('recovery');
    expect(charged.hits).toEqual([{ playerId: 'p1', amount: 16 }]);
    expect(charged.enemy.attackLanded).toBe(true);
    expect(charged.enemy.position.x).toBeCloseTo(500 + CHARGE_DISTANCE_UNITS, 0);
    expect(charged.enemy.stateUntil).toBeCloseTo(charged.now + 0.8);
    expect(charged.enemy.attackReadyAt).toBeCloseTo(charged.now + 2.5);
  });

  it('doubles recovery after a charge that misses', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 });
    // player is in range for the telegraph, then sidesteps out of the charge line
    const players = (tick: number) => [tick < 3 ? at(620, 500) : at(620, 700)];
    const r = run(boar, players, 200, (e) => e.ai === 'recovery');
    expect(r.enemy.ai).toBe('recovery');
    expect(r.hits).toEqual([]);
    expect(r.enemy.attackLanded).toBe(false);
    expect(r.enemy.stateUntil).toBeCloseTo(r.now + 0.8 * MISS_RECOVERY_MULTIPLIER);
    const back = run(r.enemy, players, 100, (e) => e.ai !== 'recovery', r.now);
    expect(back.enemy.ai).toBe('detect');
    expect(back.now - r.now).toBeCloseTo(1.6, 1);
  });

  it('never hits while telegraphing even with the player on top of it', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 }, { ai: 'telegraph', attack: 'charge', attackDir: { x: 1, y: 0 }, targetPlayerId: 'p1', stateUntil: 0.6 });
    const r = run(boar, [at(510, 500)], 20, (e) => e.ai === 'attack');
    expect(r.enemy.ai).toBe('attack');
    expect(r.hits).toEqual([]);
    expect(r.enemy.position).toEqual({ x: 500, y: 500 });
  });
});

describe('lunger (gloam mite)', () => {
  it('retreats when below 30% health and runs away from its target', () => {
    const mite = makeEnemy('m1', 'gloam_mite', { x: 500, y: 500 }, { ai: 'detect', targetPlayerId: 'p1', health: 8 });
    const player = at(540, 500);
    const r = stepEnemy(mite, ctx('gloam_mite', [player], 1));
    expect(r.enemy.ai).toBe('return');
    expect(r.enemy.stateUntil).toBe(1 + RETREAT_SECONDS);
    expect(r.events).toEqual([{ type: 'enemy:retreat', enemyEntityId: 'm1' }]);
    expect(r.enemy.position.x).toBeLessThan(500);
    expect(dist(r.enemy.position, player.position)).toBeGreaterThan(40);
    const healthy = stepEnemy({ ...mite, health: 10 }, ctx('gloam_mite', [player], 1));
    expect(healthy.enemy.ai).toBe('telegraph');
    expect(healthy.enemy.attack).toBe('lunge');
  });

  it('lunges a short distance and connects once', () => {
    const mite = makeEnemy('m1', 'gloam_mite', { x: 500, y: 500 });
    const r = run(mite, [at(550, 500)], 100, (e) => e.ai === 'recovery');
    expect(r.hits).toEqual([{ playerId: 'p1', amount: 8 }]);
    expect(r.enemy.position.x).toBeLessThanOrEqual(500 + 70 + 1);
    expect(r.enemy.stateUntil).toBeCloseTo(r.now + 0.4);
  });
});

describe('guardian (hollow sentinel)', () => {
  it('chooses slam up close and sweep at range', () => {
    const sentinel = makeEnemy('s1', 'hollow_sentinel', { x: 500, y: 500 }, { ai: 'detect', targetPlayerId: 'p1' });
    expect(stepEnemy(sentinel, ctx('hollow_sentinel', [at(540, 500)], 1)).enemy.attack).toBe('slam');
    expect(stepEnemy(sentinel, ctx('hollow_sentinel', [at(575, 500)], 1)).enemy.attack).toBe('sweep');
  });

  it('slam hits every player within the radius at the end of the window only', () => {
    const sentinel = makeEnemy('s1', 'hollow_sentinel', { x: 500, y: 500 }, { ai: 'attack', attack: 'slam', attackDir: { x: 1, y: 0 }, targetPlayerId: 'p1', stateUntil: 2 });
    const players = [at(500 + SLAM_RADIUS_UNITS - 10, 500, 'p1'), at(500, 500 - SLAM_RADIUS_UNITS + 5, 'p2'), at(600, 500, 'p3')];
    const early = stepEnemy(sentinel, ctx('hollow_sentinel', players, 1.9));
    expect(early.hits).toEqual([]);
    expect(early.enemy.ai).toBe('attack');
    const end = stepEnemy(sentinel, ctx('hollow_sentinel', players, 2));
    expect(end.hits.map((h) => h.playerId).sort()).toEqual(['p1', 'p2']);
    expect(end.hits.every((h) => h.amount === 22)).toBe(true);
    expect(end.enemy).toMatchObject({ ai: 'recovery', attack: null, attackLanded: true });
    expect(end.enemy.stateUntil).toBeCloseTo(2 + 1.2);
  });

  it('sweep respects its arc and range', () => {
    const sentinel = makeEnemy('s1', 'hollow_sentinel', { x: 500, y: 500 }, { ai: 'attack', attack: 'sweep', attackDir: { x: 1, y: 0 }, targetPlayerId: 'p1', stateUntil: 2 });
    const players = [at(550, 500, 'front'), at(540, 540, 'diag'), at(450, 500, 'behind'), at(460, 540, 'rear'), at(620, 500, 'far')];
    const end = stepEnemy(sentinel, ctx('hollow_sentinel', players, 2));
    expect(end.hits.map((h) => h.playerId).sort()).toEqual(['diag', 'front']);
  });
});

describe('return and leash', () => {
  it('walks back to the leash origin, then idles at full health with no target', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 600, y: 500 }, { ai: 'return', targetPlayerId: 'p1', health: 10, leashOrigin: { x: 500, y: 500 } });
    const r = run(boar, [], 100, (e) => e.ai === 'idle');
    expect(r.enemy).toMatchObject({ ai: 'idle', targetPlayerId: null, health: 65 });
    expect(dist(r.enemy.position, r.enemy.leashOrigin)).toBeLessThanOrEqual(8);
    expect(r.ticks).toBeGreaterThan(10);
  });

  it('recovery hands back to detect while the target lives, otherwise to return', () => {
    const boar = makeEnemy('e1', 'bramble_boar', { x: 500, y: 500 }, { ai: 'recovery', targetPlayerId: 'p1', stateUntil: 1 });
    expect(stepEnemy(boar, ctx('bramble_boar', [at(600, 500)], 0.5)).enemy.ai).toBe('recovery');
    expect(stepEnemy(boar, ctx('bramble_boar', [at(600, 500)], 1)).enemy.ai).toBe('detect');
    expect(stepEnemy(boar, ctx('bramble_boar', [], 1)).enemy.ai).toBe('return');
  });

  it('charge contact radius is the sum of both body radii', () => {
    expect(ENEMY_RADIUS_UNITS + PLAYER_HIT_RADIUS_UNITS).toBe(28);
  });
});

describe('zones', () => {
  const sim = (): IslandSim => ({
    islandId: 'isle',
    worldSeconds: 0,
    clock: { day: 0, secondsIntoCycle: 0 },
    weather: 'clear',
    bounds,
    spawn: { x: 100, y: 100 },
    players: {},
    nodes: {},
    structures: {},
    enemies: {},
    zones: [
      { id: 'z1', enemyId: 'bramble_boar', center: { x: 800, y: 800 }, radiusUnits: 120, count: 2 },
      { id: 'z2', enemyId: 'gloam_mite', center: { x: 1200, y: 400 }, radiusUnits: 64, count: 3 },
    ],
    healingZones: [],
    deathCaches: {},
    nextSerial: 7,
  });

  it('spawnEnemiesForZones populates each zone once and is idempotent', () => {
    const first = spawnEnemiesForZones({ sim: sim(), content, random: half, isBlocked: open });
    expect(Object.keys(first.enemies).sort()).toEqual(['isle:enemy:10', 'isle:enemy:11', 'isle:enemy:7', 'isle:enemy:8', 'isle:enemy:9']);
    expect(first.nextSerial).toBe(12);
    const boars = Object.values(first.enemies).filter((e) => e.zoneId === 'z1');
    expect(boars).toHaveLength(2);
    for (const b of boars) expect(dist(b.position, { x: 800, y: 800 })).toBeLessThanOrEqual(120);
    const second = spawnEnemiesForZones({ sim: first, content, random: half, isBlocked: open });
    expect(second).toBe(first);
  });

  it('spawn avoids blocked tiles when it can', () => {
    let calls = 0;
    const random = () => (calls++ % 2 === 0 ? 0 : 0.25);
    const s = spawnEnemiesForZones({ sim: { ...sim(), zones: [{ id: 'z1', enemyId: 'bramble_boar', center: { x: 800, y: 800 }, radiusUnits: 120, count: 1 }] }, content, random, isBlocked: (tx) => tx >= 25 });
    const e = Object.values(s.enemies)[0];
    expect(e).toBeDefined();
    expect(e?.position).toEqual({ x: 800, y: 800 });
  });

  it('respawnDeadEnemies recreates enemies after their timer at their zone', () => {
    const populated = spawnEnemiesForZones({ sim: sim(), content, random: half, isBlocked: open });
    const id = 'isle:enemy:7';
    const dead = populated.enemies[id];
    if (!dead) throw new Error('missing');
    const withDead: IslandSim = { ...populated, enemies: { ...populated.enemies, [id]: { ...dead, ai: 'dead', health: 0, respawnAt: 100 } } };
    const early = respawnDeadEnemies({ sim: withDead, content, now: 99, random: half, isBlocked: open });
    expect(early.sim).toBe(withDead);
    expect(early.events).toEqual([]);
    const later = respawnDeadEnemies({ sim: withDead, content, now: 100, random: half, isBlocked: open });
    expect(later.events).toHaveLength(1);
    expect(later.events[0]).toMatchObject({ type: 'enemy:spawned', enemyEntityId: id });
    expect(later.sim.enemies[id]).toMatchObject({ id, zoneId: 'z1', ai: 'idle', health: 65, respawnAt: null });
    expect(Object.keys(later.sim.enemies)).toHaveLength(5);
  });
});
