import { describe, expect, it } from 'vitest';
import {
  CYCLE_SECONDS,
  addItems,
  createEnemy,
  clockSeconds,
  createInventory,
  damageBoss,
  finalDockUnlocked,
  settleWorldBosses,
  zoneBlocker,
  type BossWorldState,
  type IslandSim,
  type SimBoss,
  type SimEvent,
  type SimPlayer,
  type WorldSim,
} from '@ashen/game-core';
import { BOSS_BY_ID, BOSS_RULES, ENEMY_BY_ID, guardianForTemplate, relicOfBoss } from '@ashen/game-data';
import { LEGACY_ISLAND_PLAN, rollIslandPlan, type IslandPlan } from '@ashen/worldgen';
import { catalogueBossContent, rollBossWorld } from './boss-roll';
import { catalogueContent, WorldHost } from './world-host';

/** M14 boss rules through the real host, catalogue and generator (06 M14 tests). */

const PLAN: IslandPlan = [
  { islandId: 'island_0', templateId: 'hearth_isle' },
  { islandId: 'island_1', templateId: 'murkmire_isle' },
  { islandId: 'island_2', templateId: 'frostglass_isle' },
  { islandId: 'island_3', templateId: 'cinder_isle' },
];
const FINAL = 'island_3';
const SEED = 4242;
const TILE = 32;
const input = (n: string) => ({ id: n, userId: `u-${n}`, characterId: 'rowan', displayName: n });
const flat = (events: { event: SimEvent }[]): SimEvent[] => events.map((e) => e.event);
let serial = 0;
const cmdId = () => `c-${(serial += 1)}`;

function newHost(opts: { plan?: IslandPlan; gate?: boolean } = {}): WorldHost {
  return new WorldHost({ seed: SEED, islandPlan: opts.plan ?? PLAN, ...(opts.gate === undefined ? {} : { finalDockGate: opts.gate }), random: seeded(7) });
}
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const island = (host: WorldHost, id: string): IslandSim => host.world.islands[id] as IslandSim;
const setIsland = (host: WorldHost, sim: IslandSim): void => {
  host.world = { ...host.world, islands: { ...host.world.islands, [sim.islandId]: sim } };
};
const setBosses = (host: WorldHost, fn: (s: BossWorldState) => BossWorldState): void => {
  host.world = { ...host.world, bosses: fn(host.world.bosses as BossWorldState) };
};
const bossesOn = (host: WorldHost, id: string): SimBoss[] => Object.values(island(host, id).bosses ?? {});
const guardian = (host: WorldHost, id: string): SimBoss => {
  const g = bossesOn(host, id).find((b) => b.kind === 'guardian' && !b.isEcho);
  if (!g) throw new Error(`no guardian on ${id}`);
  return g;
};
const patchBoss = (host: WorldHost, islandId: string, id: string, fn: (b: SimBoss) => SimBoss): void => {
  const sim = island(host, islandId);
  setIsland(host, { ...sim, bosses: { ...(sim.bosses ?? {}), [id]: fn((sim.bosses ?? {})[id] as SimBoss) } });
};
const patchPlayer = (host: WorldHost, playerId: string, fn: (p: SimPlayer) => SimPlayer): void => {
  const id = host.playerIsland(playerId) as string;
  const sim = island(host, id);
  setIsland(host, { ...sim, players: { ...sim.players, [playerId]: fn(sim.players[playerId] as SimPlayer) } });
};
/** Puts a healthy player at `pos` with no enemies around (these tests are about bosses). */
function place(host: WorldHost, playerId: string, islandId: string, pos: { x: number; y: number }): void {
  if (!host.player(playerId)) host.addPlayer(input(playerId), islandId);
  const sim = island(host, islandId);
  setIsland(host, { ...sim, enemies: {} });
  patchPlayer(host, playerId, (p) => ({ ...p, position: { ...pos }, vitals: { ...p.vitals, health: 100, hunger: 100 }, invulnerableUntil: 0 }));
}
const heal = (host: WorldHost, playerId: string) => patchPlayer(host, playerId, (p) => ({ ...p, lifeState: 'alive', respawnAt: null, vitals: { ...p.vitals, health: 100, hunger: 100 } }));
function run(host: WorldHost, seconds: number, each?: () => void, dt = 0.05): SimEvent[] {
  const out: SimEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) {
    each?.();
    out.push(...flat(host.step(dt)));
  }
  return out;
}
function setClock(host: WorldHost, day: number, secondsIntoCycle: number): void {
  const islands: Record<string, IslandSim> = {};
  for (const [id, sim] of Object.entries(host.world.islands)) islands[id] = { ...sim, clock: { day, secondsIntoCycle } };
  host.world = { ...host.world, islands };
}
function giveHotbar(host: WorldHost, playerId: string, itemId: string, quantity = 1): void {
  patchPlayer(host, playerId, (p) => {
    const r = addItems(createInventory(), [{ itemId, quantity }], (id) => catalogueContent.item(id));
    const idx = r.inventory.slots.findIndex((s) => s?.itemId === itemId);
    const hotbar = [...r.inventory.hotbar];
    hotbar[0] = idx;
    return { ...p, inventory: { ...r.inventory, hotbar } };
  });
}
/** Kills a boss with one swing: health set to 1, the player just above it facing south. */
function killWithSwing(host: WorldHost, islandId: string, bossEntityId: string, playerId: string): SimEvent[] {
  const b = (island(host, islandId).bosses ?? {})[bossEntityId] as SimBoss;
  place(host, playerId, islandId, { x: b.position.x, y: b.position.y - 30 });
  patchPlayer(host, playerId, (p) => ({ ...p, attackReadyAt: 0, gather: null }));
  patchBoss(host, islandId, bossEntityId, (x) => ({ ...x, health: 1, ai: x.ai === 'hidden' ? 'engaged' : x.ai }));
  const r = host.apply({ commandId: cmdId(), playerId, command: { type: 'player:attack', facing: 's' } });
  expect(r.accepted, String(r.reason)).toBe(true);
  return r.events;
}
const hitCtx = (host: WorldHost, islandId: string) => ({ content: catalogueContent, bosses: catalogueBossContent, random: seeded(3), isBlocked: host.ctx.env(islandId)?.isBlocked ?? (() => false), now: island(host, islandId).worldSeconds });

describe('guardians (D1, D5, D8)', () => {
  it('stand in the centre of their lair, one per generated island, idle until a player enters the arena', () => {
    const host = newHost();
    const g = guardian(host, 'island_0');
    expect(g.bossId).toBe(guardianForTemplate('hearth_isle'));
    expect(g.position).toEqual(host.ctx.env('island_0')?.bossSites?.lairCenter);
    expect(g.arenaRadiusUnits).toBe(14 * TILE);
    expect(g.ai).toBe('idle');
    expect(g.relicGrant).toBe('relic_thorn');
    host.addPlayer(input('p2'), 'island_2');
    run(host, 0.05);
    expect(guardian(host, 'island_2').bossId).toBe('rime_colossus');
  });

  it('telegraph every attack for at least 0.8 s, resolve the area when the telegraph starts, and hit inside it', () => {
    const host = newHost();
    const g = guardian(host, 'island_0');
    place(host, 'p1', 'island_0', { x: g.position.x, y: g.position.y - 40 });
    const events = run(host, 90, () => heal(host, 'p1'));
    const telegraphs = events.filter((e): e is Extract<SimEvent, { type: 'boss:telegraph' }> => e.type === 'boss:telegraph');
    expect(events.some((e) => e.type === 'boss:engaged')).toBe(true);
    expect(telegraphs.length).toBeGreaterThan(5);
    expect(new Set(telegraphs.map((t) => t.attack.attackId)).size).toBeGreaterThanOrEqual(2);
    for (const t of telegraphs) expect(t.attack.activeStartsAt - t.attack.telegraphStartsAt).toBeGreaterThanOrEqual(0.8 - 1e-9);
    expect(events.some((e) => e.type === 'player:damaged')).toBe(true);
  });

  it('scale x1.6 when 4+ players are in the arena at engage, fixed for the fight', () => {
    const host = newHost();
    const g = guardian(host, 'island_0');
    for (const id of ['a', 'b', 'c', 'd']) place(host, id, 'island_0', { x: g.position.x + 60, y: g.position.y });
    const events = run(host, 0.05);
    const engaged = events.find((e) => e.type === 'boss:engaged');
    expect(engaged).toMatchObject({ healthScaled: true, maxHealth: BOSS_BY_ID.thornback_matriarch.health * 1.6 });
    expect(guardian(host, 'island_0').maxHealth).toBe(BOSS_BY_ID.thornback_matriarch.health * 1.6);
  });

  it('change phase at the thresholds with a 2 s stagger and the phase summons (3-phase Rime: 66% and 33%)', () => {
    const host = newHost();
    host.addPlayer(input('p1'), 'island_2');
    const g = guardian(host, 'island_2');
    const events: SimEvent[] = [];
    let sim = island(host, 'island_2');
    const max = g.maxHealth;
    sim = damageBoss(sim, g.id, max * 0.3, 'p1', hitCtx(host, 'island_2'), events);
    expect(sim.bosses?.[g.id]?.phase).toBe(0);
    sim = damageBoss(sim, g.id, max * 0.05, 'p1', hitCtx(host, 'island_2'), events);
    const p1 = sim.bosses?.[g.id] as SimBoss;
    expect(p1.phase).toBe(1);
    expect(p1.ai).toBe('stagger');
    expect(p1.stateUntil - sim.worldSeconds).toBeCloseTo(2);
    sim = damageBoss(sim, g.id, max * 0.33, 'p1', hitCtx(host, 'island_2'), events);
    const p2 = sim.bosses?.[g.id] as SimBoss;
    expect(p2.phase).toBe(2);
    expect(events.filter((e) => e.type === 'boss:phase').map((e) => (e.type === 'boss:phase' ? e.phase : -1))).toEqual([1, 2]);
    // P3 brings a hollow sentinel through the normal enemy spawn path, tagged with the boss so it never respawns
    const summoned = Object.values(sim.enemies).filter((e) => e.zoneId === `boss:${g.id}`);
    expect(summoned.map((e) => e.enemyId)).toEqual(['hollow_sentinel']);
    expect(p2.summonEntityIds).toEqual(summoned.map((e) => e.id));
    for (const e of summoned) expect(host.ctx.env('island_2')?.isBlocked(Math.floor(e.position.x / TILE), Math.floor(e.position.y / TILE))).toBe(false);
  });

  it('reset after 15 s with no living player in the arena: full health, phase 1, home, summons and zones gone', () => {
    const host = newHost();
    host.addPlayer(input('p1'), 'island_2');
    const g = guardian(host, 'island_2');
    place(host, 'p1', 'island_2', { x: g.position.x + 50, y: g.position.y });
    run(host, 0.1);
    let sim = island(host, 'island_2');
    const events: SimEvent[] = [];
    sim = damageBoss(sim, g.id, g.maxHealth * 0.7, 'p1', hitCtx(host, 'island_2'), events);
    sim = { ...sim, bosses: { ...sim.bosses, [g.id]: { ...(sim.bosses?.[g.id] as SimBoss), position: { x: g.position.x + 64, y: g.position.y } } } };
    setIsland(host, sim);
    expect(Object.values(island(host, 'island_2').enemies).some((e) => e.zoneId === `boss:${g.id}`)).toBe(true);
    host.removePlayer('p1');
    expect(run(host, 14.5).some((e) => e.type === 'boss:reset')).toBe(false);
    const after = run(host, 1);
    expect(after.some((e) => e.type === 'boss:reset')).toBe(true);
    const b = guardian(host, 'island_2');
    expect(b).toMatchObject({ health: b.baseMaxHealth, maxHealth: b.baseMaxHealth, phase: 0, ai: 'idle', position: b.arenaCenter, summonEntityIds: [] });
    expect(Object.values(island(host, 'island_2').enemies).some((e) => e.zoneId === `boss:${g.id}`)).toBe(false);
    expect((island(host, 'island_2').bossZones ?? []).filter((z) => z.ownerBossEntityId === g.id)).toEqual([]);
  });

  it('grant the relic on the first kill only; the second kill and the respawned guardian give ordinary loot', () => {
    const host = newHost();
    const g = guardian(host, 'island_0');
    const first = killWithSwing(host, 'island_0', g.id, 'p1');
    const defeated = first.find((e) => e.type === 'boss:defeated');
    expect(defeated).toMatchObject({ bossId: 'thornback_matriarch', relicItemId: 'relic_thorn', firstKill: true, kind: 'guardian' });
    const cache = first.find((e): e is Extract<SimEvent, { type: 'cache:created' }> => e.type === 'cache:created');
    expect(cache?.cache.items.filter((s) => s.itemId === 'relic_thorn')).toEqual([{ itemId: 'relic_thorn', quantity: 1 }]);
    expect(cache?.cache.items.length).toBeGreaterThan(1);
    expect(first.some((e) => e.type === 'world:bosses')).toBe(true);
    const rec = host.world.bosses?.guardians.find((x) => x.islandId === 'island_0');
    expect(rec).toMatchObject({ relicClaimed: true });
    expect(rec?.defeatedAt).toBe(clockSeconds(island(host, 'island_0').clock));
    expect(bossesOn(host, 'island_0').filter((b) => b.kind === 'guardian')).toEqual([]);
    // not back before two days
    const t0 = rec?.defeatedAt as number;
    setClock(host, Math.floor((t0 + 2 * CYCLE_SECONDS - 10) / CYCLE_SECONDS), (t0 + 2 * CYCLE_SECONDS - 10) % CYCLE_SECONDS);
    run(host, 0.05);
    expect(bossesOn(host, 'island_0').filter((b) => b.kind === 'guardian')).toEqual([]);
    setClock(host, Math.floor((t0 + 2 * CYCLE_SECONDS + 1) / CYCLE_SECONDS), (t0 + 2 * CYCLE_SECONDS + 1) % CYCLE_SECONDS);
    const back = run(host, 0.05);
    expect(back.some((e) => e.type === 'boss:spawned' && e.reason === 'lair')).toBe(true);
    const respawned = guardian(host, 'island_0');
    expect(respawned.relicGrant).toBeNull();
    const second = killWithSwing(host, 'island_0', respawned.id, 'p1');
    expect(second.find((e) => e.type === 'boss:defeated')).toMatchObject({ relicItemId: null, firstKill: false });
    const loot = second.find((e): e is Extract<SimEvent, { type: 'cache:created' }> => e.type === 'cache:created');
    expect(loot?.cache.items.some((s) => s.itemId === 'relic_thorn')).toBe(false);
    expect(loot?.cache.items.length).toBeGreaterThan(0);
  });

  it('cannot be hit while hidden (vanish / burrow)', () => {
    const host = newHost();
    host.addPlayer(input('p1'), 'island_1');
    const g = guardian(host, 'island_1');
    patchBoss(host, 'island_1', g.id, (b) => ({ ...b, ai: 'hidden', stateUntil: 999 }));
    place(host, 'p1', 'island_1', { x: g.position.x, y: g.position.y - 30 });
    patchPlayer(host, 'p1', (p) => ({ ...p, attackReadyAt: 0 }));
    const r = host.apply({ commandId: cmdId(), playerId: 'p1', command: { type: 'player:attack', facing: 's' } });
    expect(r.events.some((e) => e.type === 'boss:damaged')).toBe(false);
  });
});

describe('final dock (D7)', () => {
  it('starts locked on a new 3+ island world, stays locked at one guardian and opens at two', () => {
    const host = newHost();
    expect(host.world.lockedIslandIds).toEqual([FINAL]);
    expect(finalDockUnlocked(1)).toBe(false);
    const defeat = (islandId: string, bossId: string): { islandId: string; event: SimEvent } => ({
      islandId,
      event: { type: 'boss:defeated', bossEntityId: `${islandId}:boss:1`, bossId, kind: 'guardian', islandId, isEcho: false, relicItemId: 'x', firstKill: true, byPlayerId: null, position: { x: 0, y: 0 }, drops: [] },
    });
    let world: WorldSim = host.world;
    world = settleWorldBosses(world, [defeat('island_0', 'thornback_matriarch')], host.ctx).world;
    expect(world.lockedIslandIds).toEqual([FINAL]);
    // the same guardian again does not count twice
    world = settleWorldBosses(world, [defeat('island_0', 'thornback_matriarch')], host.ctx).world;
    expect(world.lockedIslandIds).toEqual([FINAL]);
    world = settleWorldBosses(world, [defeat('island_1', 'mire_hulk')], host.ctx).world;
    expect(world.lockedIslandIds).toEqual([]);
    expect(world.knownIslandIds).toContain(FINAL);
  });

  it('a world saved with the gate off (finalDockUnlocked) stays unlocked', () => {
    const open = newHost({ gate: false });
    const save = open.toSave({ worldId: 'w', name: 'w', seed: SEED, hostUserId: 'u', createdAt: 1, now: 2, activeIslandId: 'island_0' });
    expect(save.finalDockUnlocked).toBe(true);
    const reloaded = new WorldHost({ seed: SEED, save });
    expect(reloaded.world.lockedIslandIds).toEqual([]);
  });

  it('a legacy 2-island world has no gate and no lock', () => {
    const host = newHost({ plan: LEGACY_ISLAND_PLAN });
    expect(host.world.lockedIslandIds).toEqual([]);
    expect(host.bossWorld()?.gate).toBeNull();
    expect(host.world.bosses?.finalIslandId).toBeNull();
  });
});

describe('Final Gate and the Warden (D6, D12)', () => {
  function atGate(): { host: WorldHost; gateId: string } {
    const host = newHost();
    host.addPlayer(input('p1'), FINAL);
    const gate = host.ctx.env(FINAL)?.bossSites?.gate;
    if (!gate) throw new Error('no gate');
    place(host, 'p1', FINAL, { x: gate.point.x, y: gate.point.y + 20 });
    return { host, gateId: gate.poiId };
  }
  const deliver = (host: WorldHost, gateId: string) => host.apply({ commandId: cmdId(), playerId: 'p1', command: { type: 'gate:deliver', gateEntityId: gateId, hotbarSlot: 0 } });

  it('rejects with the right reason and opens once every required relic is in', () => {
    const { host, gateId } = atGate();
    const required = PLAN.slice(0, -1).map((p) => relicOfBoss(guardianForTemplate(p.templateId)) as string);
    expect(host.bossWorld()?.gate).toMatchObject({ islandId: FINAL, gateEntityId: gateId, requiredRelicIds: required, open: false });
    giveHotbar(host, 'p1', 'wood');
    expect(deliver(host, gateId).reason).toBe('NOT_A_RELIC');
    giveHotbar(host, 'p1', relicOfBoss(guardianForTemplate('cinder_isle')) as string);
    expect(deliver(host, gateId).reason).toBe('RELIC_NOT_REQUIRED');
    giveHotbar(host, 'p1', required[0] as string);
    expect(host.apply({ commandId: cmdId(), playerId: 'p1', command: { type: 'gate:deliver', gateEntityId: 'nope', hotbarSlot: 0 } }).reason).toBe('INVALID_TARGET');
    patchPlayer(host, 'p1', (p) => ({ ...p, position: { x: p.position.x, y: p.position.y + 200 } }));
    expect(deliver(host, gateId).reason).toBe('OUT_OF_RANGE');
    patchPlayer(host, 'p1', (p) => ({ ...p, position: { x: p.position.x, y: p.position.y - 200 } }));
    const ok = deliver(host, gateId);
    expect(ok.accepted).toBe(true);
    expect(ok.events.find((e) => e.type === 'relic:delivered')).toMatchObject({ itemId: required[0], deliveredRelicIds: [required[0]], requiredRelicIds: required });
    expect(host.player('p1')?.inventory.slots.some((s) => s?.itemId === required[0])).toBe(false);
    giveHotbar(host, 'p1', required[0] as string);
    expect(deliver(host, gateId).reason).toBe('RELIC_ALREADY_DELIVERED');
    for (const id of required.slice(1)) {
      giveHotbar(host, 'p1', id);
      const r = deliver(host, gateId);
      expect(r.accepted).toBe(true);
      if (id === required[required.length - 1]) expect(r.events.some((e) => e.type === 'gate:opened')).toBe(true);
    }
    expect(host.world.bosses?.gateOpen).toBe(true);
    giveHotbar(host, 'p1', required[0] as string);
    expect(deliver(host, gateId).reason).toBe('GATE_ALREADY_OPEN');
    // the Warden takes the gate on the next step, its arena centred on the gate interact tile
    const spawned = run(host, 0.05).find((e) => e.type === 'boss:spawned');
    expect(spawned).toMatchObject({ reason: 'gate', boss: { bossId: 'ashen_warden', kind: 'final', phaseCount: 3 } });
    const gatePoint = host.ctx.env(FINAL)?.bossSites?.gate?.point;
    expect(bossesOn(host, FINAL).find((b) => b.kind === 'final')?.arenaCenter).toEqual(gatePoint);
  });

  it('echoes only guardians already defeated in this world, at 40% health, phase-1 attacks, at most one alive', () => {
    const { host } = atGate();
    setBosses(host, (s) => ({ ...s, gateOpen: true, guardians: s.guardians.map((g) => (g.islandId === 'island_1' || g.islandId === 'island_2' ? { ...g, relicClaimed: true } : g)) }));
    run(host, 0.05);
    const warden = bossesOn(host, FINAL).find((b) => b.kind === 'final') as SimBoss;
    expect([...warden.echoPool].sort()).toEqual(['mire_hulk', 'rime_colossus']);
    // phase 3 with only Echo Call ready
    const others = Object.fromEntries(BOSS_BY_ID.ashen_warden.attacks.filter((a) => a.id !== 'warden_echo_call').map((a) => [a.id, 1e9]));
    patchBoss(host, FINAL, warden.id, (b) => ({ ...b, phase: 2, ai: 'engaged', attackReadyAt: others, position: { x: b.arenaCenter.x, y: b.arenaCenter.y } }));
    place(host, 'p1', FINAL, { x: warden.arenaCenter.x + 40, y: warden.arenaCenter.y });
    const seen = new Set<string>();
    let maxAlive = 0;
    run(host, 40, () => {
      heal(host, 'p1');
      const echoes = bossesOn(host, FINAL).filter((b) => b.isEcho);
      maxAlive = Math.max(maxAlive, echoes.length);
      for (const e of echoes) {
        seen.add(e.bossId);
        expect(e.maxHealth).toBeCloseTo(BOSS_BY_ID[e.bossId as 'mire_hulk'].health * BOSS_RULES.echoHealthFraction);
        expect(e.phaseCount).toBe(1);
        expect(e.phase).toBe(0);
      }
      // the echo's attacks are its phase-1 list only
      for (const e of echoes) if (e.attack) expect(BOSS_BY_ID[e.bossId as 'mire_hulk'].phases[0]?.attackIds).toContain(e.attack.attackId);
    });
    expect(seen.size).toBeGreaterThan(0);
    for (const id of seen) expect(['mire_hulk', 'rime_colossus']).toContain(id);
    expect(maxAlive).toBe(1);
  });

  it('M14-04: the Warden appears on walkable ground at least 5 tiles from the party and waits 1.5 s before its first telegraph', () => {
    for (const seedOffset of [0, 1, 2]) {
      const { host } = atGate();
      const gate = host.ctx.env(FINAL)?.bossSites?.gate?.point as { x: number; y: number };
      host.addPlayer(input('p2'), FINAL);
      place(host, 'p2', FINAL, { x: gate.x + 30 + seedOffset * 10, y: gate.y });
      setBosses(host, (s) => ({ ...s, gateOpen: true }));
      run(host, 0.05);
      const warden = bossesOn(host, FINAL).find((b) => b.kind === 'final') as SimBoss;
      expect(warden.arenaCenter).toEqual(gate);
      for (const id of ['p1', 'p2']) {
        const p = host.player(id)?.position as { x: number; y: number };
        expect(Math.hypot(p.x - warden.position.x, p.y - warden.position.y)).toBeGreaterThanOrEqual(5 * TILE);
      }
      expect(host.ctx.env(FINAL)?.isBlocked(Math.floor(warden.position.x / TILE), Math.floor(warden.position.y / TILE))).toBe(false);
      expect(Math.hypot(warden.position.x - gate.x, warden.position.y - gate.y)).toBeLessThanOrEqual(warden.arenaRadiusUnits);
      let firstTelegraph = -1;
      run(host, 8, () => {
        heal(host, 'p1');
        heal(host, 'p2');
      }).forEach((e) => {
        if (e.type === 'boss:telegraph' && e.bossEntityId === warden.id && firstTelegraph < 0) firstTelegraph = e.attack.telegraphStartsAt;
      });
      const engaged = bossesOn(host, FINAL).find((b) => b.kind === 'final')?.engagedAt as number;
      expect(engaged).not.toBeNull();
      expect(firstTelegraph).toBeGreaterThan(0);
      expect(firstTelegraph - engaged).toBeGreaterThanOrEqual(1.5 - 1e-9);
    }
  });

  it('suppresses hazards and enemy zones inside the arena while engaged, and restores them after', () => {
    const { host } = atGate();
    setBosses(host, (s) => ({ ...s, gateOpen: true }));
    run(host, 0.05);
    const warden = bossesOn(host, FINAL).find((b) => b.kind === 'final') as SimBoss;
    const zone = island(host, FINAL).zones.find((z) => Math.hypot(z.center.x - warden.arenaCenter.x, z.center.y - warden.arenaCenter.y) <= warden.arenaRadiusUnits);
    // put an enemy of an in-arena zone (or any zone, moved inside) next to the fight
    const z = zone ?? { ...(island(host, FINAL).zones[0] as IslandSim['zones'][number]), center: { ...warden.arenaCenter } };
    const sim0 = island(host, FINAL);
    setIsland(host, { ...sim0, zones: zone ? sim0.zones : [...sim0.zones.filter((x) => x.id !== z.id), z], enemies: { 'island_3:enemy:x': createEnemy({ id: 'island_3:enemy:x', enemyId: z.enemyId, zoneId: z.id, position: { ...z.center }, info: ENEMY_BY_ID[z.enemyId as 'gloam_mite'] }) } });
    run(host, 0.1, () => heal(host, 'p1'));
    expect(island(host, FINAL).enemies['island_3:enemy:x']?.ai).toBe('dead');
    // nothing respawns into the arena while the fight is on
    const enemy = island(host, FINAL).enemies['island_3:enemy:x'] as IslandSim['enemies'][string];
    setIsland(host, { ...island(host, FINAL), enemies: { ...island(host, FINAL).enemies, [enemy.id]: { ...enemy, respawnAt: 0 } } });
    run(host, 0.1, () => heal(host, 'p1'));
    expect(island(host, FINAL).enemies['island_3:enemy:x']?.ai).toBe('dead');
    // the fight ends (reset): the zone respawns normally
    host.removePlayer('p1');
    run(host, 16);
    expect(island(host, FINAL).enemies['island_3:enemy:x']?.ai).not.toBe('dead');
  });
});

describe('roaming director (D10)', () => {
  function roamingHost(bossId: string, nextDueAt = 0): WorldHost {
    const host = newHost();
    host.addPlayer(input('p1'), 'island_0');
    setBosses(host, (s) => ({ ...s, roaming: s.roaming.map((r) => (r.islandId === 'island_0' ? { ...r, bossId, nextDueAt } : r)) }));
    return host;
  }
  const roamer = (host: WorldHost) => bossesOn(host, 'island_0').find((b) => b.kind === 'roaming');

  it('spawns only when due, with a living player on the island, inside its window', () => {
    // gloam: night only
    const host = roamingHost('gloam_mother');
    setClock(host, 3, 300);
    expect(run(host, 0.05).some((e) => e.type === 'boss:announced')).toBe(false);
    setClock(host, 3, 800);
    const events = run(host, 0.05);
    const announced = events.find((e) => e.type === 'boss:announced');
    expect(announced).toMatchObject({ bossId: 'gloam_mother', islandId: 'island_0', radiusUnits: 14 * TILE });
    expect(host.world.bosses?.roaming.find((r) => r.islandId === 'island_0')?.activeEntityId).toBe(roamer(host)?.id);
    expect(host.bossWorld()?.roaming).toEqual([{ bossEntityId: roamer(host)?.id, bossId: 'gloam_mother', islandId: 'island_0', center: roamer(host)?.arenaCenter, radiusUnits: 14 * TILE }]);
    // not due
    const early = roamingHost('gloam_mother', 1e12);
    setClock(early, 3, 800);
    expect(run(early, 0.05).some((e) => e.type === 'boss:announced')).toBe(false);
    // nobody on the island
    const empty = roamingHost('gloam_mother');
    empty.removePlayer('p1');
    setClock(empty, 3, 800);
    expect(run(empty, 0.05).some((e) => e.type === 'boss:announced')).toBe(false);
    // hollow colossus: day only
    const colossus = roamingHost('hollow_colossus');
    setClock(colossus, 3, 800);
    expect(run(colossus, 0.05).some((e) => e.type === 'boss:announced')).toBe(false);
    setClock(colossus, 3, 300);
    expect(run(colossus, 0.05).some((e) => e.type === 'boss:announced')).toBe(true);
  });

  it('keeps 20 tiles from every waystone and campfire, never stepping inside', () => {
    for (let i = 0; i < 4; i += 1) {
      const host = roamingHost('drowned_marauder');
      setClock(host, 3, 300 + i);
      run(host, 0.05);
      const b = roamer(host) as SimBoss;
      expect(b).toBeDefined();
      const waystones = host.ctx.env('island_0')?.waystones ?? [];
      expect(waystones.length).toBeGreaterThan(0);
      for (const w of waystones) expect(Math.hypot(b.position.x - w.position.x, b.position.y - w.position.y)).toBeGreaterThanOrEqual(20 * TILE);
      expect(b.keepOut.length).toBe(waystones.length);
      // lure it: a player standing at the edge of a keep-out circle
      const k = b.keepOut[0] as SimBoss['keepOut'][number];
      const dir = { x: b.position.x - k.center.x, y: b.position.y - k.center.y };
      const len = Math.hypot(dir.x, dir.y);
      place(host, 'p1', 'island_0', { x: k.center.x + (dir.x / len) * (k.radiusUnits - 10), y: k.center.y + (dir.y / len) * (k.radiusUnits - 10) });
      run(host, 6, () => {
        heal(host, 'p1');
        const now = roamer(host);
        if (now) for (const c of now.keepOut) expect(Math.hypot(now.position.x - c.center.x, now.position.y - c.center.y)).toBeGreaterThanOrEqual(c.radiusUnits - 1e-6);
      });
    }
  });

  it('leaves at dawn (gloam), at dusk (colossus), and is due again 1.5-3 days later', () => {
    const host = roamingHost('gloam_mother');
    setClock(host, 3, 800);
    run(host, 0.05);
    expect(roamer(host)).toBeDefined();
    setClock(host, 4, 10);
    const left = run(host, 0.05);
    expect(left.find((e) => e.type === 'boss:departed')).toMatchObject({ bossId: 'gloam_mother', reason: 'dawn' });
    expect(roamer(host)).toBeUndefined();
    const now = 4 * CYCLE_SECONDS + 10;
    const due = host.world.bosses?.roaming.find((r) => r.islandId === 'island_0')?.nextDueAt as number;
    expect(due).toBeGreaterThanOrEqual(now + 1.5 * CYCLE_SECONDS - 1);
    expect(due).toBeLessThanOrEqual(now + 3 * CYCLE_SECONDS + 1);

    const col = roamingHost('hollow_colossus');
    setClock(col, 3, 300);
    run(col, 0.05);
    expect(roamer(col)).toBeDefined();
    setClock(col, 3, 650);
    expect(run(col, 0.05).find((e) => e.type === 'boss:departed')).toMatchObject({ bossId: 'hollow_colossus', reason: 'dusk' });

    // the marauder stays through its first night and leaves at the following dawn
    const mar = roamingHost('drowned_marauder');
    setClock(mar, 3, 300);
    run(mar, 0.05);
    setClock(mar, 3, 800);
    expect(run(mar, 0.05).some((e) => e.type === 'boss:departed')).toBe(false);
    setClock(mar, 4, 10);
    expect(run(mar, 0.05).find((e) => e.type === 'boss:departed')).toMatchObject({ bossId: 'drowned_marauder', reason: 'dawn' });
  });

  it('rolls the same schedule for the same seed, first due 2-3 days in', () => {
    const plan = rollIslandPlan(77);
    const a = rollBossWorld(77, plan, 90);
    expect(rollBossWorld(77, plan, 90)).toEqual(a);
    expect(a.roaming.length).toBe(plan.length);
    for (const r of a.roaming) {
      expect(r.nextDueAt).toBeGreaterThanOrEqual(90 + 2 * CYCLE_SECONDS);
      expect(r.nextDueAt).toBeLessThanOrEqual(90 + 3 * CYCLE_SECONDS);
    }
    expect(BOSS_BY_ID.ashen_warden.uniqueWeaponPool).toContain(a.wardenWeaponId);
    const others = [78, 79, 80, 81].map((s) => JSON.stringify(rollBossWorld(s, plan, 90).roaming));
    expect(others.some((o) => o !== JSON.stringify(a.roaming))).toBe(true);
  });
});

describe('save v5 (D9)', () => {
  it('round-trips the boss world state; live fights are not saved and guardians come back at full health', () => {
    const host = newHost();
    const g = guardian(host, 'island_0');
    killWithSwing(host, 'island_0', g.id, 'p1');
    host.addPlayer(input('p2'), 'island_1');
    const g1 = guardian(host, 'island_1');
    patchBoss(host, 'island_1', g1.id, (b) => ({ ...b, health: 10, phase: 1 }));
    setBosses(host, (s) => ({ ...s, deliveredRelicIds: ['relic_thorn'] }));
    const save = host.toSave({ worldId: 'w', name: 'w', seed: SEED, hostUserId: 'u', createdAt: 1, now: 2, activeIslandId: 'island_0' });
    expect(save.bosses?.guardians.find((x) => x.islandId === 'island_0')).toMatchObject({ relicClaimed: true });
    expect(save.bosses?.deliveredRelicIds).toEqual(['relic_thorn']);
    const reloaded = new WorldHost({ seed: SEED, save });
    const { finalIslandId: _a, ...live } = reloaded.world.bosses as BossWorldState;
    const { finalIslandId: _b, ...before } = host.world.bosses as BossWorldState;
    expect(live).toEqual({ ...before, roaming: before.roaming.map((r) => ({ ...r, activeEntityId: null })) });
    expect(reloaded.world.bosses?.finalIslandId).toBe(FINAL);
    expect(bossesOn(reloaded, 'island_0').filter((b) => b.kind === 'guardian')).toEqual([]);
    const back = guardian(reloaded, 'island_1');
    expect(back).toMatchObject({ health: back.baseMaxHealth, phase: 0, ai: 'idle' });
  });

  it('a migrated v4 world (bosses null) rolls its schedule from the seed with every guardian alive', () => {
    const host = newHost();
    const save = { ...host.toSave({ worldId: 'w', name: 'w', seed: SEED, hostUserId: 'u', createdAt: 1, now: 2, activeIslandId: 'island_0' }), bosses: null };
    const reloaded = new WorldHost({ seed: SEED, save });
    expect(reloaded.world.bosses?.guardians.every((g) => g.defeatedAt === null && !g.relicClaimed)).toBe(true);
    expect(reloaded.world.bosses?.roaming.length).toBe(PLAN.length);
  });
});

describe('clock (M14 fix)', () => {
  it('an island first visited mid-session takes the world clock instead of day 0', () => {
    const host = newHost();
    setClock(host, 5, 400);
    host.addPlayer(input('p9'), 'island_2');
    expect(island(host, 'island_2').clock).toEqual({ day: 5, secondsIntoCycle: 400 });
  });
});

describe('attack mechanics (D12)', () => {
  /** Engages a guardian with only `attackId` ready and a player `offset` away from it. */
  function only(islandId: string, attackId: string, offset: { x: number; y: number }): { host: WorldHost; boss: SimBoss } {
    const host = newHost();
    host.addPlayer(input('p1'), islandId);
    const g = guardian(host, islandId);
    const def = BOSS_BY_ID[g.bossId as 'mire_hulk'];
    const ready = Object.fromEntries(def.attacks.filter((a) => a.id !== attackId).map((a) => [a.id, 1e9]));
    patchBoss(host, islandId, g.id, (b) => ({ ...b, ai: 'engaged', engagedAt: 0, attackReadyAt: ready }));
    place(host, 'p1', islandId, { x: g.position.x + offset.x, y: g.position.y + offset.y });
    return { host, boss: guardian(host, islandId) };
  }
  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

  it('Wade pulls players in its area up to 3 tiles toward the boss', () => {
    const { host, boss } = only('island_1', 'hulk_wade', { x: 0, y: 5 * TILE });
    const before = dist(host.player('p1')?.position ?? { x: 0, y: 0 }, boss.position);
    const events = run(host, 2, () => patchPlayer(host, 'p1', (p) => ({ ...p, vitals: { ...p.vitals, health: 100 } })));
    const pulled = events.find((e) => e.type === 'player:pulled');
    expect(pulled).toBeDefined();
    const after = dist(host.player('p1')?.position ?? { x: 0, y: 0 }, boss.position);
    expect(before - after).toBeGreaterThan(TILE);
    expect(before - after).toBeLessThanOrEqual(3 * TILE + 1);
  });

  it('Ring Slam slows (timed, never saved) and slowed players move slower', () => {
    const { host } = only('island_2', 'rime_ring_slam', { x: 0, y: 40 });
    const events = run(host, 2.5, () => patchPlayer(host, 'p1', (p) => ({ ...p, vitals: { ...p.vitals, health: 100 } })));
    expect(events.find((e) => e.type === 'player:affliction')).toMatchObject({ status: 'slow', active: true });
    const p = host.player('p1') as SimPlayer;
    expect(p.slowUntil ?? 0).toBeGreaterThan(island(host, 'island_2').worldSeconds);
    // compare a slowed and an unslowed step on open ground
    const start = { ...p.position };
    host.move('p1', { x: 1, y: 0 }, 0.1);
    const slowed = dist(host.player('p1')?.position ?? start, start);
    patchPlayer(host, 'p1', (q) => ({ ...q, slowUntil: 0, slowFraction: 0, position: { ...start } }));
    host.move('p1', { x: 1, y: 0 }, 0.1);
    const normal = dist(host.player('p1')?.position ?? start, start);
    if (normal > 0) expect(slowed).toBeLessThan(normal);
    const save = host.toSave({ worldId: 'w', name: 'w', seed: SEED, hostUserId: 'u', createdAt: 1, now: 2, activeIslandId: 'island_2' });
    expect(JSON.stringify(save)).not.toContain('slowUntil');
  });

  it('Shard Wall leaves a wall that blocks movement for its duration', () => {
    const { host } = only('island_2', 'rime_shard_wall', { x: 0, y: 5 * TILE });
    run(host, 2, () => patchPlayer(host, 'p1', (p) => ({ ...p, vitals: { ...p.vitals, health: 100 } })));
    const wall = (island(host, 'island_2').bossZones ?? []).find((z) => z.kind === 'shard_wall');
    expect(wall).toMatchObject({ blocksMovement: true });
    const g = wall?.geometry;
    if (g?.shape !== 'line') throw new Error('shard wall is a line');
    const mid = { x: g.origin.x + g.direction.x * g.lengthUnits * 0.5, y: g.origin.y + g.direction.y * g.lengthUnits * 0.5 };
    const blocked = zoneBlocker(island(host, 'island_2'), () => false);
    expect(blocked(Math.floor(mid.x / TILE), Math.floor(mid.y / TILE))).toBe(true);
  });

  it("the Wyrm's phase 2 opens two pulsing ember vents on walkable tiles", () => {
    const host = newHost();
    host.addPlayer(input('p1'), FINAL);
    const g = guardian(host, FINAL);
    expect(g.bossId).toBe('ember_wyrm');
    const events: SimEvent[] = [];
    const sim = damageBoss(island(host, FINAL), g.id, g.maxHealth * 0.4, 'p1', hitCtx(host, FINAL), events);
    const vents = (sim.bossZones ?? []).filter((z) => z.kind === 'ember_vent');
    expect(vents).toHaveLength(2);
    for (const v of vents) {
      expect(v.pulse).toMatchObject({ cycleSeconds: 6, burstSeconds: 0.5 });
      expect(v.pulse?.telegraphSeconds).toBeGreaterThanOrEqual(0.8);
      if (v.geometry.shape === 'circle') expect(host.ctx.env(FINAL)?.isBlocked(Math.floor(v.geometry.center.x / TILE), Math.floor(v.geometry.center.y / TILE))).toBe(false);
    }
  });
});
