import { describe, expect, it } from 'vitest';
import { BALANCE, occupancyLookup, tileCenter, type IslandSim, type SimEvent, type SimPlayer } from '@ashen/game-core';
import { POI_BY_ID } from '@ashen/game-data';
import { LEGACY_ISLAND_PLAN } from '@ashen/worldgen';
import { WorldHost } from './world-host';

/** M11: checkpoints through the real host, catalogue and generator (the same path the server runs). */

let counter = 0;
const cmd = (host: WorldHost, playerId: string, command: Parameters<WorldHost['apply']>[0]['command']) => {
  counter += 1;
  return host.apply({ commandId: `c${counter}`, playerId, command });
};
const input = (n: string) => ({ id: n, userId: `u-${n}`, characterId: 'rowan', displayName: n });
const waystones = (host: WorldHost, islandId: string) => (host.metadata(islandId)?.pois ?? []).filter((p) => p.poiId === 'waystone');
const standAt = (host: WorldHost, playerId: string, position: { x: number; y: number }): void => {
  const id = host.playerIsland(playerId) as string;
  const sim = host.world.islands[id] as IslandSim;
  const p = sim.players[playerId] as SimPlayer;
  host.world = { ...host.world, islands: { ...host.world.islands, [id]: { ...sim, players: { ...sim.players, [playerId]: { ...p, position } } } } };
};
const patch = (host: WorldHost, playerId: string, fn: (p: SimPlayer) => SimPlayer): void => {
  const id = host.playerIsland(playerId) as string;
  const sim = host.world.islands[id] as IslandSim;
  host.world = { ...host.world, islands: { ...host.world.islands, [id]: { ...sim, players: { ...sim.players, [playerId]: fn(sim.players[playerId] as SimPlayer) } } } };
};
const site = (host: WorldHost, islandId: string, index = 0) => {
  const w = waystones(host, islandId)[index];
  if (!w) throw new Error('no waystone');
  return { id: w.id, at: tileCenter(w.interactTile.tx, w.interactTile.ty) };
};
const kill = (host: WorldHost, playerId: string): void =>
  patch(host, playerId, (p) => ({ ...p, lifeState: 'dead', respawnAt: 0, vitals: { ...p.vitals, health: 0 } }));
const types = (events: SimEvent[]) => events.map((e) => e.type);

describe('checkpoint:activate', () => {
  it('sets the checkpoint on a waystone in range, and the next death respawns there', () => {
    const host = new WorldHost({ seed: 99, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    const w = site(host, 'island_0');
    standAt(host, 'p1', { x: w.at.x + 20, y: w.at.y });
    const r = cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id });
    expect(r.accepted).toBe(true);
    expect(r.events).toEqual([{ type: 'player:checkpoint_set', playerId: 'p1', checkpoint: { islandId: 'island_0', kind: 'waystone', entityId: w.id }, source: 'activated' }]);
    expect(host.player('p1')?.checkpoint).toEqual({ islandId: 'island_0', kind: 'waystone', entityId: w.id });
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id }).reason).toBe('ALREADY_ACTIVE');

    standAt(host, 'p1', { x: 5, y: 5 });
    kill(host, 'p1');
    const back = cmd(host, 'p1', { type: 'player:respawn' });
    expect(back.accepted).toBe(true);
    expect(host.player('p1')?.position).toEqual(w.at);
    expect(host.player('p1')?.lifeState).toBe('alive');
  });

  it('refuses out of range, unknown ids, non-checkpoints and a dead player', () => {
    const host = new WorldHost({ seed: 99, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    const w = site(host, 'island_0');
    const range = POI_BY_ID.waystone.reward.kind === 'checkpoint' ? POI_BY_ID.waystone.reward.activationRangeUnits : 0;
    expect(range).toBe(48);
    standAt(host, 'p1', { x: w.at.x + range + 4, y: w.at.y });
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id }).reason).toBe('OUT_OF_RANGE');
    standAt(host, 'p1', { x: w.at.x + range - 2, y: w.at.y });
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id }).accepted).toBe(true);
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: 'island_0:poi:999' }).reason).toBe('INVALID_TARGET');
    const nodeId = Object.keys((host.island('island_0') as IslandSim).nodes)[0] as string;
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: nodeId }).reason).toBe('NOT_A_CHECKPOINT');
    kill(host, 'p1');
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id }).reason).toBe('NOT_ALIVE');
  });

  it('placing a campfire sets the owner checkpoint (even next to a waystone); only the owner may re-activate it', () => {
    const host = new WorldHost({ seed: 99, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    host.addPlayer(input('p2'));
    const w = site(host, 'island_0');
    patch(host, 'p1', (p) => ({ ...p, inventory: { ...p.inventory, slots: [{ itemId: 'campfire_kit', quantity: 1 }, ...p.inventory.slots.slice(1)] } }));
    standAt(host, 'p1', w.at);
    const sim = host.island('island_0') as IslandSim;
    const env = host.ctx.env('island_0');
    if (!env) throw new Error('env');
    const occupied = occupancyLookup(sim, host.content);
    let tile: { tx: number; ty: number } | null = null;
    const ptx = Math.floor(w.at.x / 32);
    const pty = Math.floor(w.at.y / 32);
    for (let r = 2; r <= 8 && !tile; r += 1) {
      for (let dy = -r; dy <= r && !tile; dy += 1) {
        for (let dx = -r; dx <= r && !tile; dx += 1) {
          const o = { tx: ptx + dx, ty: pty + dy };
          if ([0, 1].every((a) => [0, 1].every((b) => env.isBuildable(o.tx + a, o.ty + b) && !occupied(o.tx + a, o.ty + b)))) tile = o;
        }
      }
    }
    if (!tile) throw new Error('no tile');
    expect(Object.keys(sim.structures)).toHaveLength(0);
    const placed = cmd(host, 'p1', { type: 'structure:place', structureId: 'campfire', tile, rotation: 0 });
    expect(placed.accepted, String(placed.reason)).toBe(true);
    const fire = Object.keys((host.island('island_0') as IslandSim).structures)[0] as string;
    const cp = { islandId: 'island_0', kind: 'campfire', entityId: fire };
    expect(placed.events.find((e) => e.type === 'player:checkpoint_set')).toEqual({ type: 'player:checkpoint_set', playerId: 'p1', checkpoint: cp, source: 'placed' });
    expect(host.player('p1')?.checkpoint).toEqual(cp);

    // switch to the waystone and back to the own campfire
    standAt(host, 'p1', w.at);
    expect(cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id }).accepted).toBe(true);
    const target = (host.island('island_0') as IslandSim).structures[fire];
    if (!target) throw new Error('fire');
    const centre = tileCenter(target.tile.tx, target.tile.ty);
    standAt(host, 'p1', { x: centre.x + 16, y: centre.y + 16 });
    const back = cmd(host, 'p1', { type: 'checkpoint:activate', entityId: fire });
    expect(back.accepted, String(back.reason)).toBe(true);
    kill(host, 'p1');
    cmd(host, 'p1', { type: 'player:respawn' });
    const at = host.player('p1')?.position;
    expect(Math.hypot((at?.x ?? 0) - (target.tile.tx + 1) * 32, (at?.y ?? 0) - (target.tile.ty + 1) * 32)).toBeLessThan(1);

    // someone else's campfire is refused
    standAt(host, 'p2', { x: centre.x + 16, y: centre.y + 16 });
    expect(cmd(host, 'p2', { type: 'checkpoint:activate', entityId: fire }).reason).toBe('NOT_YOUR_CAMPFIRE');
  });
});

describe('respawn and restore resolve from the checkpoint', () => {
  it('moves one player to the checkpoint island on respawn without moving the party (and not to wrong-island coordinates)', () => {
    const host = new WorldHost({ seed: 7, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    host.addPlayer(input('p2'));
    // p1 sets a checkpoint on island_1, then is back on island_0 where it dies
    host.addPlayer(input('scout'), 'island_1');
    const w1 = site(host, 'island_1');
    standAt(host, 'scout', w1.at);
    expect(cmd(host, 'scout', { type: 'checkpoint:activate', entityId: w1.id }).accepted).toBe(true);
    const cp = host.player('scout')?.checkpoint;
    const removed = host.removePlayer('scout') as SimPlayer;
    const island0 = host.island('island_0') as IslandSim;
    host.world = { ...host.world, islands: { ...host.world.islands, island_0: { ...island0, players: { ...island0.players, scout: { ...removed, islandId: 'island_0', position: { x: 100, y: 100 } } } } } };
    expect(host.playerIsland('scout')).toBe('island_0');
    kill(host, 'scout');
    const r = cmd(host, 'scout', { type: 'player:respawn' });
    expect(r.accepted).toBe(true);
    expect(types(r.events)).toEqual(['island:transition', 'player:respawned']);
    expect(r.events[0]).toMatchObject({ playerIds: ['scout'], fromIslandId: 'island_0', toIslandId: 'island_1' });
    expect(r.islandId).toBe('island_1');
    expect(host.playerIsland('scout')).toBe('island_1');
    expect(host.player('scout')?.position).toEqual(w1.at);
    expect(host.player('scout')?.checkpoint).toEqual(cp);
    expect(host.playerIsland('p1')).toBe('island_0');
    expect(host.playerIsland('p2')).toBe('island_0');
  });

  it('auto-respawn across islands also moves the player', () => {
    const host = new WorldHost({ seed: 7, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    host.addPlayer(input('p2'), 'island_1');
    const w1 = site(host, 'island_1');
    standAt(host, 'p2', w1.at);
    cmd(host, 'p2', { type: 'checkpoint:activate', entityId: w1.id });
    const removed = host.removePlayer('p2') as SimPlayer;
    const island0 = host.island('island_0') as IslandSim;
    host.world = { ...host.world, islands: { ...host.world.islands, island_0: { ...island0, players: { ...island0.players, p2: { ...removed, islandId: 'island_0', lifeState: 'dead', respawnAt: 0 } } } } };
    const events: SimEvent[] = [];
    for (let i = 0; i < (BALANCE.death.respawnDelaySeconds * 3 + 2) * 20; i += 1) events.push(...host.step(0.05).map((e) => e.event));
    expect(host.playerIsland('p2')).toBe('island_1');
    expect(host.player('p2')?.lifeState).toBe('alive');
    expect(types(events)).toContain('island:transition');
  });

  it('falls back to the island spawn and rewrites the checkpoint when its entity is missing', () => {
    const host = new WorldHost({ seed: 99, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    const spawn = (host.island('island_0') as IslandSim).spawn;
    for (const checkpoint of [
      { islandId: 'island_0', kind: 'waystone', entityId: 'island_0:poi:404' },
      { islandId: 'island_0', kind: 'campfire', entityId: 'island_0:structure:404' },
    ] as const) {
      patch(host, 'p1', (p) => ({ ...p, checkpoint }));
      standAt(host, 'p1', { x: 3, y: 3 });
      kill(host, 'p1');
      expect(cmd(host, 'p1', { type: 'player:respawn' }).accepted).toBe(true);
      expect(host.player('p1')?.position).toEqual(spawn);
      expect(host.player('p1')?.checkpoint).toEqual({ islandId: 'island_0', kind: 'spawn', entityId: null });
    }
  });

  it('restorePlayer stands a parked player at the checkpoint with the same bag, ignoring the saved position', () => {
    const host = new WorldHost({ seed: 99, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer(input('p1'));
    const w = site(host, 'island_0', 1);
    standAt(host, 'p1', w.at);
    cmd(host, 'p1', { type: 'checkpoint:activate', entityId: w.id });
    patch(host, 'p1', (p) => ({ ...p, position: { x: 400, y: 400 }, vitals: { health: 41, hunger: 33, stamina: 90 }, inventory: { ...p.inventory, slots: [{ itemId: 'wood_log', quantity: 7 }, ...p.inventory.slots.slice(1)] } }));
    const parked = host.removePlayer('p1') as SimPlayer;
    host.restorePlayer(parked);
    const back = host.player('p1') as SimPlayer;
    expect(back.position).toEqual(w.at);
    expect(back.inventory).toEqual(parked.inventory);
    expect(back.equipment).toEqual(parked.equipment);
    expect(back.vitals).toEqual({ health: 41, hunger: 33, stamina: 90 });
    // a vanished entity restores at spawn and rewrites the checkpoint
    const lost = { ...parked, checkpoint: { islandId: 'island_0', kind: 'waystone' as const, entityId: 'island_0:poi:404' } };
    host.removePlayer('p1');
    host.restorePlayer(lost);
    expect(host.player('p1')?.position).toEqual((host.island('island_0') as IslandSim).spawn);
    expect(host.player('p1')?.checkpoint.kind).toBe('spawn');
  });
});
