import { describe, expect, it } from 'vitest';
import { addItems, arrivalPoint, type SimEvent } from '@ashen/game-core';
import { type IslandPlan, rollIslandPlan } from '@ashen/worldgen';
import { migrateWorldSave } from './save';
import { WorldHost } from './world-host';

/** M13: the archipelago plan, the final-dock gate and sailing a whole world, through the real host and generator. */

const PLAYER = 'solo';
const PLAN_5: IslandPlan = [
  { islandId: 'island_0', templateId: 'hearth_isle' },
  { islandId: 'island_1', templateId: 'greenveil_isle' },
  { islandId: 'island_2', templateId: 'murkmire_isle' },
  { islandId: 'island_3', templateId: 'cinder_isle' },
  { islandId: 'island_4', templateId: 'frostglass_isle' },
];

let counter = 0;
const nextId = (): string => {
  counter += 1;
  return `a${counter}`;
};

function hostWithRaft(host: WorldHost): string {
  host.addPlayer({ id: PLAYER, userId: 'u1', characterId: 'rowan', displayName: 'R' });
  const first = host.world.islands.island_0;
  const env = host.ctx.env('island_0');
  const dock = env?.dockTiles[0];
  const me = first?.players[PLAYER];
  if (!first || !env || !dock || !me) throw new Error('no island, dock or player');
  const arrival = arrivalPoint(first, env, host.content);
  const inventory = addItems(me.inventory, [{ itemId: 'raft_kit', quantity: 1 }], (id) => host.content.item(id)).inventory;
  host.world = { ...host.world, islands: { ...host.world.islands, island_0: { ...first, players: { ...first.players, [PLAYER]: { ...me, inventory, position: { x: dock.tx * 32 + 16, y: dock.ty * 32 + 16 } } } } } };
  const placed = host.apply({ commandId: nextId(), playerId: PLAYER, command: { type: 'structure:place', structureId: 'raft_dock', tile: arrival.origin, rotation: arrival.rotation } });
  const dockId = placed.events.find((e): e is Extract<SimEvent, { type: 'structure:placed' }> => e.type === 'structure:placed')?.structureEntityId;
  if (!placed.accepted || !dockId) throw new Error(`could not place the raft: ${placed.reason}`);
  return dockId;
}

const raftOn = (host: WorldHost, islandId: string): string => {
  const dock = Object.values(host.world.islands[islandId]?.structures ?? {}).find((s) => s.structureId === 'raft_dock');
  if (!dock) throw new Error(`no raft on ${islandId}`);
  return dock.id;
};

describe('archipelago host (M13)', () => {
  it('rolls the plan from the seed when none is given and keeps island 0 as Hearth', () => {
    const host = new WorldHost({ seed: 2024 });
    expect(host.islandPlan).toEqual(rollIslandPlan(2024));
    expect(host.islandPlan[0]?.templateId).toBe('hearth_isle');
    expect(host.world.islands.island_0).toBeDefined();
    expect(host.metadata('island_0')?.templateId).toBe('hearth_isle');
  });

  it('forces the start template of a new world (solo QA), for every template', () => {
    for (const templateId of ['hearth_isle', 'greenveil_isle', 'murkmire_isle', 'frostglass_isle', 'cinder_isle'] as const) {
      const host = new WorldHost({ seed: 31, startTemplateId: templateId });
      expect(host.metadata('island_0')?.templateId).toBe(templateId);
    }
  });

  it('with the gate off every island is known from the start', () => {
    const host = new WorldHost({ seed: 5, islandPlan: PLAN_5, finalDockGate: false });
    expect(host.world.knownIslandIds).toEqual(['island_0', 'island_1', 'island_2', 'island_3', 'island_4']);
    expect(host.world.lockedIslandIds).toEqual([]);
    expect(host.finalIslandId).toBe('island_4');
  });

  it('with the gate on the final island is hidden, travel there is DESTINATION_LOCKED, and unlocking opens it', () => {
    const host = new WorldHost({ seed: 5, islandPlan: PLAN_5, finalDockGate: true });
    expect(host.world.knownIslandIds).toEqual(['island_0', 'island_1', 'island_2', 'island_3']);
    expect(host.world.lockedIslandIds).toEqual(['island_4']);
    const dockId = hostWithRaft(host);
    const locked = host.apply({ commandId: nextId(), playerId: PLAYER, command: { type: 'island:travel', dockEntityId: dockId, destinationIslandId: 'island_4' } });
    expect(locked.accepted).toBe(false);
    expect(locked.reason).toBe('DESTINATION_LOCKED');
    expect(host.playerIsland(PLAYER)).toBe('island_0');
    expect(host.unlockFinalIsland()).toBe(true);
    expect(host.unlockFinalIsland()).toBe(false);
    expect(host.world.knownIslandIds).toContain('island_4');
    const open = host.apply({ commandId: nextId(), playerId: PLAYER, command: { type: 'island:travel', dockEntityId: dockId, destinationIslandId: 'island_4' } });
    expect(open.accepted).toBe(true);
    expect(host.playerIsland(PLAYER)).toBe('island_4');
  });

  it('the unlock survives a save and reload; a locked world stays locked', () => {
    const meta = { worldId: 'w', name: 'n', seed: 5, hostUserId: 'u1', createdAt: 0, now: 1, activeIslandId: 'island_0' };
    const host = new WorldHost({ seed: 5, islandPlan: PLAN_5, finalDockGate: true });
    const lockedSave = migrateWorldSave(JSON.parse(JSON.stringify(host.toSave(meta))));
    expect(lockedSave.ok && lockedSave.save.finalDockUnlocked).toBe(false);
    if (!lockedSave.ok) return;
    expect(lockedSave.save.islandPlan).toEqual(PLAN_5);
    expect(new WorldHost({ seed: 5, save: lockedSave.save, finalDockGate: true }).world.lockedIslandIds).toEqual(['island_4']);
    host.unlockFinalIsland();
    const openSave = migrateWorldSave(JSON.parse(JSON.stringify(host.toSave(meta))));
    expect(openSave.ok && openSave.save.finalDockUnlocked).toBe(true);
    if (!openSave.ok) return;
    const reloaded = new WorldHost({ seed: 5, save: openSave.save, finalDockGate: true });
    expect(reloaded.world.lockedIslandIds).toEqual([]);
    expect(reloaded.world.knownIslandIds).toContain('island_4');
  });

  it('a 5-island world can be sailed end to end by one player with a single raft', () => {
    const host = new WorldHost({ seed: 5, islandPlan: PLAN_5, finalDockGate: false });
    hostWithRaft(host);
    for (const [from, to] of [['island_0', 'island_1'], ['island_1', 'island_2'], ['island_2', 'island_3'], ['island_3', 'island_4']] as const) {
      const sail = host.apply({ commandId: nextId(), playerId: PLAYER, command: { type: 'island:travel', dockEntityId: raftOn(host, from), destinationIslandId: to } });
      expect(sail.accepted, `${from} -> ${to}: ${sail.reason}`).toBe(true);
      expect(host.playerIsland(PLAYER)).toBe(to);
      expect(host.metadata(to)?.templateId).toBe(PLAN_5.find((p) => p.islandId === to)?.templateId);
    }
    expect(host.metadata('island_4')?.isFinal).toBe(true);
    expect(host.metadata('island_4')?.pois.some((p) => p.poiId === 'final_gate')).toBe(true);
    expect(host.metadata('island_3')?.isFinal).toBe(false);
    expect(host.metadata('island_3')?.pois.some((p) => p.poiId === 'final_gate')).toBe(false);
  });
});
