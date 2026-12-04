import { describe, expect, it } from 'vitest';
import {
  addPlayer,
  createIslandSim,
  createPlayer,
  createSimBoss,
  damageBoss,
  inGeometry,
  stepIslandBosses,
  type BossStepContext,
  type IslandSim,
  type SimBoss,
  type SimEvent,
  type TelegraphGeometry,
  type Vec2,
} from '@ashen/game-core';
import { BOSS_BY_ID, type BossId } from '@ashen/game-data';
import type { IslandPlan } from '@ashen/worldgen';
import { catalogueBossContent } from './boss-roll';
import { catalogueContent, WorldHost } from './world-host';

/** M14 attack geometry and boss movement on a synthetic 60x60 island with chosen blocked tiles (gaps closed before QA). */

const TILE = 32;
const W = 60;
const CENTER: Vec2 = { x: 30.5 * TILE, y: 30.5 * TILE };
const ARENA = 14 * TILE;
const key = (tx: number, ty: number) => `${tx},${ty}`;
const tileOf = (p: Vec2) => ({ tx: Math.floor(p.x / TILE), ty: Math.floor(p.y / TILE) });

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** About 18% of the arena blocked in scattered 1-tile rocks (D6 option C worst case), never on the centre or the given keep-clear spots. */
function scatteredRocks(seed: number, keepClear: Vec2[]): Set<string> {
  const r = seeded(seed);
  const out = new Set<string>();
  for (let ty = 0; ty < W; ty += 1) {
    for (let tx = 0; tx < W; tx += 1) {
      const c = { x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
      if (Math.hypot(c.x - CENTER.x, c.y - CENTER.y) < 2 * TILE) continue;
      if (keepClear.some((k) => Math.hypot(c.x - k.x, c.y - k.y) < 1.5 * TILE)) continue;
      if (r() < 0.18) out.add(key(tx, ty));
    }
  }
  return out;
}

interface Fight {
  sim: IslandSim;
  ctx: BossStepContext;
  blocked: (tx: number, ty: number) => boolean;
  events: SimEvent[];
  bossId: string;
}

/** A boss in the middle, engaged, with only `attackId` ready (in the phase that holds it), and players at `players`. */
function fight(bossId: BossId, attackId: string, players: Vec2[], rocks = new Set<string>()): Fight {
  let sim = createIslandSim({ islandId: 't', widthTiles: W, heightTiles: W, spawnTile: { tx: 30, ty: 30 }, resources: [], enemyZones: [] }, catalogueContent);
  sim = { ...sim, worldSeconds: 100 };
  players.forEach((pos, i) => {
    const p = createPlayer(sim, { id: `p${i}`, userId: `u${i}`, characterId: 'rowan', displayName: `p${i}` }, catalogueContent);
    sim = addPlayer(sim, { ...p, position: { ...pos } });
  });
  const def = BOSS_BY_ID[bossId];
  const phase = Math.max(0, def.phases.findIndex((p) => (p.attackIds as readonly string[]).includes(attackId)));
  const ready = Object.fromEntries(def.attacks.filter((a) => a.id !== attackId).map((a) => [a.id, 1e9]));
  const boss: SimBoss = { ...createSimBoss({ id: 't:boss:1', def, position: CENTER, arenaCenter: CENTER }), ai: 'engaged', engagedAt: 100, phase, attackReadyAt: ready };
  sim = { ...sim, bosses: { [boss.id]: boss } };
  const blocked = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= W || ty >= W || rocks.has(key(tx, ty));
  const ctx: BossStepContext = { content: catalogueContent, bosses: catalogueBossContent, random: seeded(11), isBlocked: blocked, now: 100, prevNow: 100, dt: 0.05, settleDeath: (s, p) => ({ next: s, p }) };
  return { sim, ctx, blocked, events: [], bossId: boss.id };
}

/** Steps the fight; players are healed every tick so nobody dies; `each` runs after every tick. */
function run(f: Fight, seconds: number, each?: (f: Fight) => void): void {
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    const now = f.sim.worldSeconds + 0.05;
    const players = Object.fromEntries(Object.values(f.sim.players).map((p) => [p.id, { ...p, lifeState: 'alive' as const, vitals: { ...p.vitals, health: 100 }, invulnerableUntil: 0 }]));
    f.ctx = { ...f.ctx, now, prevNow: f.sim.worldSeconds };
    f.sim = stepIslandBosses({ ...f.sim, worldSeconds: now, players }, f.ctx, f.events);
    each?.(f);
  }
}
const boss = (f: Fight): SimBoss => f.sim.bosses?.[f.bossId] as SimBoss;
const telegraphs = (f: Fight): TelegraphGeometry[] => f.events.flatMap((e) => (e.type === 'boss:telegraph' ? [e.attack.geometry] : []));
const damaged = (f: Fight, playerId: string) => f.events.filter((e) => e.type === 'player:damaged' && e.playerId === playerId).length;
const walkableInArena = (f: Fight, c: Vec2, margin = 0) => {
  const t = tileOf(c);
  return !f.blocked(t.tx, t.ty) && Math.hypot(c.x - CENTER.x, c.y - CENTER.y) <= ARENA - margin + 1e-6;
};
const centersOf = (g: TelegraphGeometry): Vec2[] => (g.shape === 'zone' || g.shape === 'ring' ? g.centers : []);
const arena = { center: CENTER, radiusUnits: ARENA };

describe('boss attack geometry', () => {
  it('Tidal Sweep lays a 10x2 line through the target and hits only inside it', () => {
    const f = fight('drowned_marauder', 'marauder_tidal_sweep', [{ x: CENTER.x, y: CENTER.y + 4 * TILE }, { x: CENTER.x + 10 * TILE, y: CENTER.y - 8 * TILE }]);
    run(f, 2);
    const g = telegraphs(f)[0];
    expect(g).toMatchObject({ shape: 'line', lengthUnits: 10 * TILE, widthUnits: 2 * TILE });
    expect(inGeometry({ x: CENTER.x, y: CENTER.y + 4 * TILE }, g as TelegraphGeometry, 0, arena)).toBe(true);
    expect(damaged(f, 'p0')).toBeGreaterThan(0);
    expect(damaged(f, 'p1')).toBe(0);
  });

  it('Avalanche drops one circle under each player in the arena and the rest on walkable tiles inside it', () => {
    const players = [{ x: CENTER.x + 5 * TILE, y: CENTER.y }, { x: CENTER.x - 6 * TILE, y: CENTER.y + 2 * TILE }];
    const f = fight('rime_colossus', 'rime_avalanche', players, scatteredRocks(1, players));
    run(f, 0.1);
    const g = telegraphs(f)[0] as TelegraphGeometry;
    expect(g.shape).toBe('zone');
    const cs = centersOf(g);
    expect(cs).toHaveLength(3);
    expect(cs.slice(0, 2)).toEqual(players);
    expect(walkableInArena(f, cs[2] as Vec2, 2 * TILE)).toBe(true);
  });

  it("the Wyrm's Ember Rain lands six circles on walkable tiles inside the arena, even with 18% of it blocked", () => {
    for (const seed of [2, 3, 4, 5, 6]) {
      const f = fight('ember_wyrm', 'wyrm_ember_rain', [{ x: CENTER.x + 3 * TILE, y: CENTER.y }], scatteredRocks(seed, [{ x: CENTER.x + 3 * TILE, y: CENTER.y }]));
      run(f, 0.1);
      const cs = centersOf(telegraphs(f)[0] as TelegraphGeometry);
      expect(cs).toHaveLength(6);
      for (const c of cs) expect(walkableInArena(f, c, 1.5 * TILE)).toBe(true);
    }
  });

  it("the Warden's Ember Rain targets the players, then walkable tiles inside the arena", () => {
    const players = [{ x: CENTER.x + 4 * TILE, y: CENTER.y }];
    const f = fight('ashen_warden', 'warden_ember_rain', players, scatteredRocks(7, players));
    run(f, 0.1);
    const cs = centersOf(telegraphs(f)[0] as TelegraphGeometry);
    expect(cs).toHaveLength(5);
    expect(cs[0]).toEqual(players[0]);
    for (const c of cs) expect(walkableInArena(f, c)).toBe(true);
  });

  it('Ash Storm: safe circles on walkable tiles inside the arena; damage outside them only', () => {
    const f = fight('ashen_warden', 'warden_ash_storm', [{ x: CENTER.x + 3 * TILE, y: CENTER.y }, { x: CENTER.x - 3 * TILE, y: CENTER.y }], scatteredRocks(8, []));
    run(f, 0.1);
    const g = telegraphs(f)[0] as Extract<TelegraphGeometry, { shape: 'zone' }>;
    expect(g).toMatchObject({ shape: 'zone', safe: true });
    expect(g.centers).toHaveLength(3);
    for (const c of g.centers) expect(walkableInArena(f, c, 2 * TILE)).toBe(true);
    // p0 shelters in the first safe circle; p1 stands in the open
    const safe = g.centers[0] as Vec2;
    let open: Vec2 | null = null;
    for (let r = 2; r < 13 && !open; r += 1) {
      for (let a = 0; a < 16 && !open; a += 1) {
        const p = { x: CENTER.x + Math.cos(a) * r * TILE, y: CENTER.y + Math.sin(a) * r * TILE };
        if (walkableInArena(f, p) && g.centers.every((c) => Math.hypot(p.x - c.x, p.y - c.y) > g.radiusUnits + 20)) open = p;
      }
    }
    if (!open) throw new Error('no open spot');
    const pin = (fx: Fight) => {
      fx.sim = { ...fx.sim, players: { ...fx.sim.players, p0: { ...(fx.sim.players.p0 as IslandSim['players'][string]), position: { ...safe } }, p1: { ...(fx.sim.players.p1 as IslandSim['players'][string]), position: { ...(open as Vec2) } } } };
    };
    pin(f);
    run(f, 7.5, pin);
    expect(damaged(f, 'p1')).toBeGreaterThanOrEqual(4);
    expect(damaged(f, 'p0')).toBe(0);
  });
});

describe('boss movement', () => {
  it('Burrow: untargetable while hidden, resurfaces on a walkable tile inside the arena', () => {
    const target = { x: CENTER.x + 6 * TILE, y: CENTER.y + 2 * TILE };
    const f = fight('gloam_mother', 'gloam_burrow', [target], scatteredRocks(9, [target]));
    run(f, 0.1);
    expect(boss(f).ai).toBe('hidden');
    const ev: SimEvent[] = [];
    const after = damageBoss(f.sim, f.bossId, 50, 'p0', { content: catalogueContent, bosses: catalogueBossContent, random: seeded(1), isBlocked: f.blocked, now: f.sim.worldSeconds }, ev);
    expect(ev).toEqual([]);
    expect(after.bosses?.[f.bossId]?.health).toBe(boss(f).health);
    run(f, 2.2);
    expect(boss(f).ai).not.toBe('hidden');
    expect(walkableInArena(f, boss(f).position)).toBe(true);
    expect(Math.hypot(boss(f).position.x - target.x, boss(f).position.y - target.y)).toBeLessThan(TILE);
  });

  it('Vanish: reappears inside the arena on walkable ground even when "behind the farthest player" is outside it', () => {
    const edge = { x: CENTER.x + 13.5 * TILE, y: CENTER.y };
    const f = fight('verdant_stalker', 'stalker_vanish', [edge, { x: CENTER.x + 2 * TILE, y: CENTER.y }], scatteredRocks(10, [edge]));
    run(f, 0.1);
    expect(boss(f).ai).toBe('hidden');
    run(f, 2.2);
    expect(walkableInArena(f, boss(f).position)).toBe(true);
    expect(Math.hypot(boss(f).position.x - edge.x, boss(f).position.y - edge.y)).toBeLessThan(TILE);
  });

  it('the Matriarch charge and the Stalker lunge stop at a wall instead of passing through it', () => {
    for (const [bossId, attackId] of [['thornback_matriarch', 'matriarch_charge'], ['verdant_stalker', 'stalker_lunge']] as const) {
      const wall = new Set<string>();
      for (let tx = 20; tx <= 40; tx += 1) wall.add(key(tx, 33));
      const f = fight(bossId, attackId, [{ x: CENTER.x, y: CENTER.y + 6 * TILE }], wall);
      run(f, 3, (fx) => {
        const t = tileOf(boss(fx).position);
        expect(fx.blocked(t.tx, t.ty)).toBe(false);
        expect(boss(fx).position.y).toBeLessThan(33 * TILE);
      });
      expect(f.events.some((e) => e.type === 'boss:telegraph' && e.attack.attackId === attackId)).toBe(true);
    }
  });
});

describe('roaming bosses on a real island', () => {
  const PLAN: IslandPlan = [
    { islandId: 'island_0', templateId: 'hearth_isle' },
    { islandId: 'island_1', templateId: 'murkmire_isle' },
    { islandId: 'island_2', templateId: 'frostglass_isle' },
  ];
  function roaming(bossId: string): WorldHost {
    const host = new WorldHost({ seed: 4242, islandPlan: PLAN, random: seeded(5) });
    host.addPlayer({ id: 'p1', userId: 'u1', characterId: 'rowan', displayName: 'p1' }, 'island_0');
    host.world = { ...host.world, bosses: { ...(host.world.bosses as NonNullable<WorldHost['world']['bosses']>), roaming: (host.world.bosses?.roaming ?? []).map((r) => (r.islandId === 'island_0' ? { ...r, bossId, nextDueAt: 0 } : r)) } };
    const islands: WorldHost['world']['islands'] = {};
    for (const [id, sim] of Object.entries(host.world.islands)) islands[id] = { ...sim, clock: { day: 3, secondsIntoCycle: 300 } };
    host.world = { ...host.world, islands };
    return host;
  }
  const roamer = (host: WorldHost) => Object.values(host.world.islands.island_0?.bosses ?? {}).find((b) => b.kind === 'roaming');

  it('a ruins boss rolled for an island whose generated POIs have no ruin still spawns, at a valid point (fallback: any walkable point)', () => {
    const host = roaming('hollow_colossus');
    const hosted = host.islands.get('island_0');
    const sites = hosted?.env.bossSites;
    if (!hosted || !sites) throw new Error('no boss sites');
    hosted.env = { ...hosted.env, bossSites: { ...sites, ruinPoints: [] } };
    host.step(0.05);
    const b = roamer(host);
    expect(b?.bossId).toBe('hollow_colossus');
    const env = host.ctx.env('island_0');
    const t = tileOf(b?.position as Vec2);
    expect(env?.isBlocked(t.tx, t.ty)).toBe(false);
    for (const k of b?.keepOut ?? []) expect(Math.hypot((b as SimBoss).position.x - k.center.x, (b as SimBoss).position.y - k.center.y)).toBeGreaterThanOrEqual(k.radiusUnits);
  });

  it('the marauder at the shore never walks onto water and never leaves its 14-tile circle', () => {
    const host = roaming('drowned_marauder');
    host.step(0.05);
    const b = roamer(host) as SimBoss;
    expect(b).toBeDefined();
    const env = host.ctx.env('island_0');
    const shore = (env?.bossSites?.shorePoints ?? []).filter((p) => Math.hypot(p.x - b.arenaCenter.x, p.y - b.arenaCenter.y) < b.arenaRadiusUnits - 16);
    expect(shore.length).toBeGreaterThan(0);
    // the player hops between shore tiles inside the circle, so the boss chases (and charges, harpoons, sweeps) along the waterline
    for (let i = 0; i < 400; i += 1) {
      const spot = shore[Math.floor(i / 40) % shore.length] as Vec2;
      const sim = host.world.islands.island_0 as IslandSim;
      const p = sim.players.p1 as IslandSim['players'][string];
      host.world = { ...host.world, islands: { ...host.world.islands, island_0: { ...sim, enemies: {}, players: { ...sim.players, p1: { ...p, lifeState: 'alive', respawnAt: null, position: { ...spot }, vitals: { ...p.vitals, health: 100, hunger: 100 } } } } } };
      host.step(0.05);
      const now = roamer(host);
      if (!now) continue;
      const t = tileOf(now.position);
      expect(env?.isBlocked(t.tx, t.ty)).toBe(false);
      expect(Math.hypot(now.position.x - now.arenaCenter.x, now.position.y - now.arenaCenter.y)).toBeLessThanOrEqual(now.arenaRadiusUnits + 1e-6);
    }
  });
});
