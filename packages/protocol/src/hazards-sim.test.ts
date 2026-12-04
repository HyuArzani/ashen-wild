import { describe, expect, it } from 'vitest';
import { addItems, BALANCE, tileCenter, ventPhaseAt, type IslandSim, type SimEvent, type SimPlayer } from '@ashen/game-core';
import { HAZARD_BY_ID, ITEM_BY_ID } from '@ashen/game-data';
import type { IslandPlan } from '@ashen/worldgen';
import { catalogueContent, islandHazardsFor, WorldHost } from './world-host';

/** M13 hazard rules through the real host, catalogue and generator. */

const PLAN: IslandPlan = [
  { islandId: 'island_0', templateId: 'hearth_isle' },
  { islandId: 'island_1', templateId: 'murkmire_isle' },
  { islandId: 'island_2', templateId: 'frostglass_isle' },
  { islandId: 'island_3', templateId: 'cinder_isle' },
];
const SEED = 4242;
const input = (n: string) => ({ id: n, userId: `u-${n}`, characterId: 'rowan', displayName: n });
const flat = (events: { event: SimEvent }[]): SimEvent[] => events.map((e) => e.event);

function hostWith(islandId: string, ...players: string[]): WorldHost {
  const host = new WorldHost({ seed: SEED, islandPlan: PLAN });
  for (const id of players) host.addPlayer(input(id), islandId);
  // no wandering enemies: these tests are about hazards
  const sim = host.world.islands[islandId] as IslandSim;
  host.world = { ...host.world, islands: { ...host.world.islands, [islandId]: { ...sim, enemies: {} } } };
  return host;
}
const patch = (host: WorldHost, playerId: string, fn: (p: SimPlayer) => SimPlayer): void => {
  const id = host.playerIsland(playerId) as string;
  const sim = host.world.islands[id] as IslandSim;
  host.world = { ...host.world, islands: { ...host.world.islands, [id]: { ...sim, players: { ...sim.players, [playerId]: fn(sim.players[playerId] as SimPlayer) } } } };
};
const at = (host: WorldHost, playerId: string, position: { x: number; y: number }): void => patch(host, playerId, (p) => ({ ...p, position, vitals: { ...p.vitals, health: 100, hunger: 100 } }));
const run = (host: WorldHost, seconds: number, dt = 0.05): SimEvent[] => {
  const out: SimEvent[] = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) out.push(...flat(host.step(dt)));
  return out;
};
const hazardEvents = (events: SimEvent[], type: 'hazard:damaged' | 'player:status') => events.filter((e) => e.type === type);
const sites = (host: WorldHost, islandId: string, kind: 'pool' | 'vent') => islandHazardsFor(host.metadata(islandId) as NonNullable<ReturnType<WorldHost['metadata']>>).sites.filter((s) => s.kind === kind);

describe('hazard sites from worldgen', () => {
  it('map every placed pool and vent with catalogue numbers, and cold only on Frostglass', () => {
    const host = hostWith('island_1', 'p1');
    host.addPlayer(input('p2'), 'island_2');
    host.addPlayer(input('p3'), 'island_3');
    const pools = sites(host, 'island_1', 'pool');
    expect(pools.length).toBeGreaterThanOrEqual(3);
    for (const s of pools) expect(s).toMatchObject({ hazardId: 'poison_pool', damagePerSecond: 2 });
    const vents = sites(host, 'island_3', 'vent');
    expect(vents.length).toBeGreaterThanOrEqual(3);
    for (const s of vents) expect(s).toMatchObject({ hazardId: 'heat_vent', damage: 12, timing: { cycleSeconds: 6, telegraphSeconds: 1.2, burstSeconds: 0.5 } });
    expect(host.ctx.env('island_1')?.hazards?.coldHungerMultiplier).toBe(1);
    expect(host.ctx.env('island_2')?.hazards?.coldHungerMultiplier).toBe(1.5);
    expect(host.ctx.env('island_3')?.hazards?.coldHungerMultiplier).toBe(1);
  });

  it('every vent telegraphs for at least 0.8 s before it bursts', () => {
    expect(HAZARD_BY_ID.heat_vent.kind === 'vent' && HAZARD_BY_ID.heat_vent.telegraphSeconds).toBeGreaterThanOrEqual(0.8);
    const host = hostWith('island_3', 'p1');
    for (const s of sites(host, 'island_3', 'vent')) {
      const timing = s.timing as NonNullable<typeof s.timing>;
      // walk the clock in 10 ms steps and measure each telegraph window
      let lastPhase = ventPhaseAt(0, s.id, timing).phase;
      let telegraphStart = -1;
      for (let t = 0; t < 30; t += 0.01) {
        const phase = ventPhaseAt(t, s.id, timing).phase;
        if (phase === 'telegraph' && lastPhase !== 'telegraph') telegraphStart = t;
        if (phase === 'burst' && lastPhase === 'telegraph' && telegraphStart >= 0) expect(t - telegraphStart).toBeGreaterThanOrEqual(0.8 - 0.011);
        lastPhase = phase;
      }
    }
  });
});

describe('poison pools', () => {
  it('hurt a living player standing in one for 2 per second and flag them poisoned', () => {
    const host = hostWith('island_1', 'p1');
    const pool = sites(host, 'island_1', 'pool')[0] as ReturnType<typeof sites>[number];
    at(host, 'p1', pool.center);
    const events = run(host, 5);
    const hits = hazardEvents(events, 'hazard:damaged');
    expect(hits.length).toBeGreaterThanOrEqual(4);
    for (const h of hits) expect(h).toMatchObject({ type: 'hazard:damaged', playerId: 'p1', hazardId: 'poison_pool', hazardEntityId: pool.id, amount: 2 });
    expect(host.player('p1')?.poisoned).toBe(true);
    expect(100 - (host.player('p1')?.vitals.health ?? 100)).toBeGreaterThanOrEqual(8);
  });

  it('do nothing to a player outside, and clear the poisoned flag on leaving', () => {
    const host = hostWith('island_1', 'p1');
    const pool = sites(host, 'island_1', 'pool')[0] as ReturnType<typeof sites>[number];
    at(host, 'p1', pool.center);
    run(host, 1.5);
    expect(host.player('p1')?.poisoned).toBe(true);
    at(host, 'p1', host.island('island_1')?.spawn ?? { x: 0, y: 0 });
    const events = run(host, 3);
    expect(hazardEvents(events, 'hazard:damaged')).toEqual([]);
    expect(host.player('p1')?.poisoned).toBe(false);
  });

  it('are harmless under a herbal tonic ward, which lasts 120 s and then reports expiry', () => {
    const host = hostWith('island_1', 'p1');
    const pool = sites(host, 'island_1', 'pool')[0] as ReturnType<typeof sites>[number];
    patch(host, 'p1', (p) => ({ ...p, inventory: addItems(p.inventory, [{ itemId: 'herbal_tonic', quantity: 1 }], (id) => catalogueContent.item(id)).inventory }));
    const slot = host.player('p1')?.inventory.slots.findIndex((s) => s?.itemId === 'herbal_tonic') ?? -1;
    expect(slot).toBeGreaterThanOrEqual(0);
    patch(host, 'p1', (p) => ({ ...p, inventory: { ...p.inventory, hotbar: p.inventory.hotbar.map((h, i) => (i === 0 ? slot : h)) } }));
    const r = host.apply({ commandId: 'tonic', playerId: 'p1', command: { type: 'player:use_item', hotbarSlot: 0 } });
    expect(r.accepted).toBe(true);
    const now = host.island('island_1')?.worldSeconds ?? 0;
    expect(hazardEvents(r.events, 'player:status')).toEqual([{ type: 'player:status', playerId: 'p1', status: 'poison_ward', active: true, untilWorldSeconds: now + 120 }]);
    expect(ITEM_BY_ID.herbal_tonic.grantsStatus).toEqual({ status: 'poison_ward', durationSeconds: 120 });
    at(host, 'p1', pool.center);
    const events = run(host, 20, 0.5);
    expect(hazardEvents(events, 'hazard:damaged')).toEqual([]);
    expect(host.player('p1')?.poisoned).toBe(false);
    // let the ward run out, then the pool bites again
    const after = run(host, 105, 1);
    const expired = hazardEvents(after, 'player:status');
    expect(expired).toEqual([{ type: 'player:status', playerId: 'p1', status: 'poison_ward', active: false, untilWorldSeconds: now + 120 }]);
    expect(hazardEvents(after, 'hazard:damaged').length).toBeGreaterThan(0);
    expect(host.player('p1')?.poisonWardUntil).toBe(0);
  });

  it('can kill, then the player is dead and takes nothing more', () => {
    const host = hostWith('island_1', 'p1');
    const pool = sites(host, 'island_1', 'pool')[0] as ReturnType<typeof sites>[number];
    at(host, 'p1', pool.center);
    patch(host, 'p1', (p) => ({ ...p, vitals: { ...p.vitals, health: 3 } }));
    const events = run(host, 4, 0.5);
    expect(events.filter((e) => e.type === 'player:died')).toHaveLength(1);
    expect(host.player('p1')?.lifeState).toBe('dead');
    const more = run(host, 5, 0.5);
    expect(hazardEvents(more, 'hazard:damaged')).toEqual([]);
  });
});

describe('heat vents', () => {
  const vent = (host: WorldHost) => sites(host, 'island_3', 'vent')[0] as ReturnType<typeof sites>[number];

  it('burst once per cycle for 12 damage to a player inside, and only after the telegraph', () => {
    const host = hostWith('island_3', 'p1');
    const v = vent(host);
    const timing = v.timing as NonNullable<typeof v.timing>;
    at(host, 'p1', v.center);
    const hits: { t: number; amount: number }[] = [];
    let sawTelegraphBeforeHit = 0;
    for (let i = 0; i < 20 * 20; i += 1) {
      const before = host.island('island_3')?.worldSeconds ?? 0;
      const events = flat(host.step(0.05));
      for (const e of events) {
        if (e.type === 'hazard:damaged' && e.hazardEntityId === v.id) {
          hits.push({ t: before + 0.05, amount: e.amount });
          if (ventPhaseAt(before, v.id, timing).phase === 'telegraph' || ventPhaseAt(before - 0.9, v.id, timing).phase === 'telegraph') sawTelegraphBeforeHit += 1;
        }
      }
      patch(host, 'p1', (p) => ({ ...p, vitals: { ...p.vitals, health: 100 } }));
    }
    // 20 s at a 6 s cycle: three or four bursts, 12 each, one per cycle
    expect(hits.length).toBeGreaterThanOrEqual(3);
    expect(hits.length).toBeLessThanOrEqual(4);
    for (const h of hits) expect(h.amount).toBe(12);
    for (let i = 1; i < hits.length; i += 1) expect((hits[i]?.t ?? 0) - (hits[i - 1]?.t ?? 0)).toBeCloseTo(6, 1);
    expect(sawTelegraphBeforeHit).toBe(hits.length);
  });

  it('spare a player who steps out during the telegraph, and one who is dodging', () => {
    const host = hostWith('island_3', 'p1', 'p2');
    const v = vent(host);
    const timing = v.timing as NonNullable<typeof v.timing>;
    const away = { x: v.center.x + v.radiusUnits + 200, y: v.center.y };
    at(host, 'p1', v.center);
    at(host, 'p2', v.center);
    let escaped = false;
    const hitPlayers = new Set<string>();
    for (let i = 0; i < 20 * 14; i += 1) {
      const now = host.island('island_3')?.worldSeconds ?? 0;
      if (!escaped && ventPhaseAt(now, v.id, timing).phase === 'telegraph') {
        at(host, 'p1', away);
        patch(host, 'p2', (p) => ({ ...p, invulnerableUntil: now + 5 }));
        escaped = true;
      }
      for (const e of flat(host.step(0.05))) if (e.type === 'hazard:damaged') hitPlayers.add(e.playerId);
      if (escaped && ventPhaseAt(now, v.id, timing).phase === 'dormant' && now > 7) break;
    }
    expect(escaped).toBe(true);
    expect(hitPlayers.has('p1')).toBe(false);
    expect(hitPlayers.has('p2')).toBe(false);
  });

  it('never hurt a player who is parked (removed from the sim)', () => {
    const host = hostWith('island_3', 'p1');
    const v = vent(host);
    at(host, 'p1', v.center);
    host.removePlayer('p1');
    expect(hazardEvents(run(host, 14, 0.1), 'hazard:damaged')).toEqual([]);
  });
});

describe('cold', () => {
  const hungerLost = (host: WorldHost, seconds: number): number => {
    const before = host.player('p1')?.vitals.hunger ?? 0;
    run(host, seconds, 0.5);
    return before - (host.player('p1')?.vitals.hunger ?? 0);
  };
  const centre = (host: WorldHost, islandId: string) => host.island(islandId)?.spawn ?? { x: 0, y: 0 };

  it('drains hunger 1.5x faster on Frostglass outside firelight, and flags the player chilled', () => {
    const calm = hostWith('island_0', 'p1');
    at(calm, 'p1', centre(calm, 'island_0'));
    const base = hungerLost(calm, 60);
    expect(base).toBeCloseTo(60 / BALANCE.hunger.secondsPerPoint, 5);
    expect(calm.player('p1')?.chilled).toBe(false);

    const cold = hostWith('island_2', 'p1');
    at(cold, 'p1', centre(cold, 'island_2'));
    expect(hungerLost(cold, 60)).toBeCloseTo(base * 1.5, 5);
    expect(cold.player('p1')?.chilled).toBe(true);
  });

  it('is held off by campfire light and by a warming stew', () => {
    const lit = hostWith('island_2', 'p1');
    const spawn = centre(lit, 'island_2');
    at(lit, 'p1', spawn);
    const sim = lit.island('island_2') as IslandSim;
    const tile = { tx: Math.floor(spawn.x / 32), ty: Math.floor(spawn.y / 32) };
    lit.world = { ...lit.world, islands: { ...lit.world.islands, island_2: { ...sim, structures: { ...sim.structures, fire: { id: 'fire', structureId: 'campfire', ownerPlayerId: 'p1', tile, rotation: 0 } } } } };
    expect(hungerLost(lit, 60)).toBeCloseTo(60 / BALANCE.hunger.secondsPerPoint, 5);
    expect(lit.player('p1')?.chilled).toBe(false);

    const warm = hostWith('island_2', 'p1');
    at(warm, 'p1', centre(warm, 'island_2'));
    patch(warm, 'p1', (p) => ({ ...p, warmthUntil: 1000 }));
    expect(hungerLost(warm, 60)).toBeCloseTo(60 / BALANCE.hunger.secondsPerPoint, 5);
    expect(warm.player('p1')?.chilled).toBe(false);
    expect(ITEM_BY_ID.warming_stew.grantsStatus).toEqual({ status: 'warmth', durationSeconds: 240 });
    void tileCenter;
  });

  it('a warming stew starts warmth for 240 s and a second stew refreshes rather than stacks', () => {
    const host = hostWith('island_2', 'p1');
    patch(host, 'p1', (p) => ({ ...p, inventory: addItems(p.inventory, [{ itemId: 'warming_stew', quantity: 2 }], (id) => catalogueContent.item(id)).inventory }));
    const slot = host.player('p1')?.inventory.slots.findIndex((s) => s?.itemId === 'warming_stew') ?? -1;
    patch(host, 'p1', (p) => ({ ...p, vitals: { ...p.vitals, hunger: 10 }, inventory: { ...p.inventory, hotbar: p.inventory.hotbar.map((h, i) => (i === 0 ? slot : h)) } }));
    const first = host.apply({ commandId: 's1', playerId: 'p1', command: { type: 'player:use_item', hotbarSlot: 0 } });
    const t0 = host.island('island_2')?.worldSeconds ?? 0;
    expect(hazardEvents(first.events, 'player:status')).toEqual([{ type: 'player:status', playerId: 'p1', status: 'warmth', active: true, untilWorldSeconds: t0 + 240 }]);
    run(host, 30, 1);
    const second = host.apply({ commandId: 's2', playerId: 'p1', command: { type: 'player:use_item', hotbarSlot: 0 } });
    const t1 = host.island('island_2')?.worldSeconds ?? 0;
    expect(host.player('p1')?.warmthUntil).toBe(t1 + 240);
    expect(second.accepted).toBe(true);
  });
});
