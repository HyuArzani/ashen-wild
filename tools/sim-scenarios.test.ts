import { describe, expect, it } from 'vitest';
import {
  ATTACK_COOLDOWN_SECONDS,
  BALANCE,
  PLACEMENT_RANGE_UNITS,
  addItems,
  addPlayer,
  applyCommand,
  createCommandLedger,
  createEnemy,
  createIslandSim,
  createPlayer,
  footprintCenter,
  occupancyLookup,
  spawnEnemiesForZones,
  stationsInReach,
  stepSim,
  STRUCTURE_INTERACT_RANGE,
  tileCenter,
  type IslandSim,
  type SimCommand,
  arrivalPoint,
  type SimContent,
  type SimContext,
  type SimEvent,
  type WorldSim,
} from '@ashen/game-core';
import { CATALOGUE, CHARACTER_BY_ID, ENEMY_BY_ID, ITEM_BY_ID, MILESTONE_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, SKILL_NODE_BY_ID, STRUCTURE_BY_ID } from '@ashen/game-data';
import { WorldHost, applyWorldSave, migrateWorldSave, toWorldSave } from '@ashen/protocol';
import { BUILDABLE, LEGACY_ISLAND_PLAN, PASSABLE, TERRAIN_TILES, createRng, generateIsland } from '@ashen/worldgen';

/**
 * End-to-end scenarios from 06 §5 run against the real catalogue, the real
 * generator and the pure sim — exactly what the client and the server share.
 */

const content: SimContent = {
  item: (id) => (id in ITEM_BY_ID ? ITEM_BY_ID[id as keyof typeof ITEM_BY_ID] : undefined),
  node: (id) => (id in RESOURCE_NODE_BY_ID ? RESOURCE_NODE_BY_ID[id as keyof typeof RESOURCE_NODE_BY_ID] : undefined),
  recipe: (id) => (id in RECIPE_BY_ID ? RECIPE_BY_ID[id as keyof typeof RECIPE_BY_ID] : undefined),
  recipes: () => CATALOGUE.recipes,
  structure: (id) => (id in STRUCTURE_BY_ID ? STRUCTURE_BY_ID[id as keyof typeof STRUCTURE_BY_ID] : undefined),
  enemy: (id) => (id in ENEMY_BY_ID ? ENEMY_BY_ID[id as keyof typeof ENEMY_BY_ID] : undefined),
  character: (id) => (id in CHARACTER_BY_ID ? CHARACTER_BY_ID[id as keyof typeof CHARACTER_BY_ID] : undefined),
  milestone: (id) => (id in MILESTONE_BY_ID ? MILESTONE_BY_ID[id as keyof typeof MILESTONE_BY_ID] : undefined),
  skill: (id) => (id in SKILL_NODE_BY_ID ? SKILL_NODE_BY_ID[id as keyof typeof SKILL_NODE_BY_ID] : undefined),
};

const PLAYER = 'p1';

function world(seed = 4242) {
  const gen = generateIsland({ worldSeed: seed, islandId: 'island_0', templateId: 'hearth_isle' });
  if (!gen.ok) throw new Error(gen.error);
  const { terrain, metadata, resources } = gen.island;
  const tileAt = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= terrain.widthTiles || ty >= terrain.heightTiles ? 'deep_water' : (TERRAIN_TILES[terrain.tiles[ty * terrain.widthTiles + tx] ?? 0] ?? 'deep_water'));
  const rng = createRng(seed);
  const ctx: SimContext = {
    content,
    random: () => rng.next(),
    isBlocked: (tx, ty) => !PASSABLE[tileAt(tx, ty)],
    isBuildable: (tx, ty) => BUILDABLE[tileAt(tx, ty)],
    isDock: (tx, ty) => gen.island.metadata.dockTiles.some((d) => d.tx === tx && d.ty === ty),
    ledger: createCommandLedger(),
  };
  let sim = createIslandSim({ islandId: metadata.islandId, widthTiles: metadata.widthTiles, heightTiles: metadata.heightTiles, spawnTile: metadata.spawnTile, resources, enemyZones: metadata.enemyZones }, content);
  sim = addPlayer(sim, createPlayer(sim, { id: PLAYER, userId: 'u1', characterId: 'rowan', displayName: 'Rowan' }, content));
  return { sim, ctx, island: gen.island };
}

let seq = 0;
function run(sim: IslandSim, ctx: SimContext, command: SimCommand) {
  seq += 1;
  return applyCommand(sim, { commandId: `c${seq}`, playerId: PLAYER, command }, ctx);
}

function stepFor(sim: IslandSim, ctx: SimContext, seconds: number, dt = 0.05): { sim: IslandSim; events: SimEvent[] } {
  const events: SimEvent[] = [];
  let s = sim;
  for (let t = 0; t < seconds; t += dt) {
    const r = stepSim(s, dt, ctx);
    s = r.sim;
    events.push(...r.events);
  }
  return { sim: s, events };
}

function give(sim: IslandSim, items: { itemId: string; quantity: number }[]): IslandSim {
  const p = sim.players[PLAYER];
  if (!p) throw new Error('no player');
  const r = addItems(p.inventory, items, (id) => content.item(id));
  expect(r.rejected).toEqual([]);
  return { ...sim, players: { ...sim.players, [PLAYER]: { ...p, inventory: r.inventory } } };
}

function player(sim: IslandSim) {
  const p = sim.players[PLAYER];
  if (!p) throw new Error('no player');
  return p;
}

describe('survival loop (M4)', () => {
  it('eats a starting berry from the hotbar and tracks hunger', () => {
    const { sim: s0, ctx } = world();
    let sim: IslandSim = { ...s0, players: { ...s0.players, [PLAYER]: { ...player(s0), vitals: { ...player(s0).vitals, hunger: 50 } } } };
    const slot = player(sim).inventory.slots.findIndex((x) => x?.itemId === 'berry');
    const hot = player(sim).inventory.hotbar.indexOf(slot);
    expect(hot).toBeGreaterThanOrEqual(0);
    const r = run(sim, ctx, { type: 'player:use_item', hotbarSlot: hot });
    expect(r.accepted).toBe(true);
    expect(r.events.map((e) => e.type)).toContain('player:ate');
    sim = r.sim;
    expect(player(sim).vitals.hunger).toBe(60);
    expect(player(sim).inventory.slots[slot]?.quantity).toBe(3);
    // the field knife is not food
    const knife = player(sim).inventory.slots.findIndex((x) => x?.itemId === 'field_knife');
    const bad = run(sim, ctx, { type: 'player:use_item', hotbarSlot: player(sim).inventory.hotbar.indexOf(knife) });
    expect(bad.accepted).toBe(false);
    expect(bad.reason).toBe('NOT_EDIBLE');
  });

  it('drains hunger over time, then starves after the grace period', () => {
    const { sim: s0, ctx } = world();
    const { sim: s1 } = stepFor(s0, ctx, 60, 1);
    expect(player(s1).vitals.hunger).toBeCloseTo(BALANCE.hunger.max - 60 / BALANCE.hunger.secondsPerPoint, 3);
    const { sim: s2, events } = stepFor(s1, ctx, BALANCE.hunger.max * BALANCE.hunger.secondsPerPoint + BALANCE.hunger.starvationGraceSeconds + 20, 1);
    expect(player(s2).vitals.hunger).toBe(0);
    expect(events.some((e) => e.type === 'player:starving')).toBe(true);
    expect(player(s2).vitals.health).toBeLessThan(BALANCE.health.max);
    expect(player(s2).vitals.health).toBeGreaterThan(0);
  });

  it('runs dusk, night and dawn, granting the first-night milestone', () => {
    const { sim: s0, ctx } = world();
    const { sim, events } = stepFor(s0, ctx, BALANCE.dayCycle.daySeconds + BALANCE.dayCycle.nightSeconds + 5, 1);
    const phases = events.filter((e): e is Extract<SimEvent, { type: 'clock:phase' }> => e.type === 'clock:phase').map((e) => e.phase);
    expect(phases.slice(0, 3)).toEqual(['dusk', 'night', 'dawn']);
    expect(player(sim).milestoneIds).toContain('first_night_survived');
    expect(sim.clock.day).toBe(1);
  });

  it('crafts a campfire kit atomically, places it in range, and unlocks campfire cooking', () => {
    const { sim: s0, ctx } = world();
    const stone = run(s0, ctx, { type: 'craft:request', recipeId: 'campfire' });
    expect(stone.accepted).toBe(false);
    expect(stone.reason).toBe('INSUFFICIENT_INGREDIENTS');
    let sim = give(s0, [{ itemId: 'branch', quantity: 4 }, { itemId: 'stone', quantity: 2 }, { itemId: 'raw_meat', quantity: 1 }]);
    const crafted = run(sim, ctx, { type: 'craft:request', recipeId: 'campfire' });
    expect(crafted.accepted).toBe(true);
    sim = crafted.sim;
    expect(player(sim).inventory.slots.some((x) => x?.itemId === 'campfire_kit')).toBe(true);
    expect(player(sim).inventory.slots.some((x) => x?.itemId === 'branch')).toBe(false);
    expect(player(sim).milestoneIds).toContain('first_craft');
    // cooking needs a campfire in reach
    const noFire = run(sim, ctx, { type: 'craft:request', recipeId: 'cooked_meat' });
    expect(noFire.reason).toBe('WRONG_STATION');

    // find a buildable 2x2 near the player and stand next to it
    const occupied = occupancyLookup(sim, content);
    const p = player(sim);
    const ptx = Math.floor(p.position.x / 32);
    const pty = Math.floor(p.position.y / 32);
    let origin: { tx: number; ty: number } | null = null;
    for (let r = 1; r <= 6 && !origin; r += 1) {
      for (let dy = -r; dy <= r && !origin; dy += 1) {
        for (let dx = -r; dx <= r && !origin; dx += 1) {
          const o = { tx: ptx + dx, ty: pty + dy };
          const tiles = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [o.tx + (x ?? 0), o.ty + (y ?? 0)] as const);
          if (tiles.every(([x, y]) => ctx.isBuildable(x, y) && !occupied(x, y))) origin = o;
        }
      }
    }
    expect(origin).not.toBeNull();
    if (!origin) return;
    const centre = footprintCenter(origin, { width: 2, height: 2 }, 0);
    sim = { ...sim, players: { ...sim.players, [PLAYER]: { ...p, position: { x: centre.x - 48, y: centre.y } } } };
    // out of range first
    const far = run({ ...sim, players: { ...sim.players, [PLAYER]: { ...player(sim), position: { x: centre.x - PLACEMENT_RANGE_UNITS - 40, y: centre.y } } } }, ctx, { type: 'structure:place', structureId: 'campfire', tile: origin, rotation: 0 });
    expect(far.reason).toBe('OUT_OF_RANGE');
    const placed = run(sim, ctx, { type: 'structure:place', structureId: 'campfire', tile: origin, rotation: 0 });
    expect(placed.accepted).toBe(true);
    sim = placed.sim;
    expect(Object.keys(sim.structures)).toHaveLength(1);
    expect(player(sim).inventory.slots.some((x) => x?.itemId === 'campfire_kit')).toBe(false);
    expect(player(sim).milestoneIds).toContain('campfire_built');
    expect(player(sim).respawnPoint.position).toEqual(centre);
    expect(stationsInReach(sim, content, player(sim).position, STRUCTURE_INTERACT_RANGE).has('campfire')).toBe(true);
    // same tiles twice is rejected
    const again = run(give(sim, [{ itemId: 'campfire_kit', quantity: 1 }]), ctx, { type: 'structure:place', structureId: 'campfire', tile: origin, rotation: 0 });
    expect(again.reason).toBe('INVALID_PLACEMENT');
    const cooked = run(sim, ctx, { type: 'craft:request', recipeId: 'cooked_meat' });
    expect(cooked.accepted).toBe(true);
    expect(player(cooked.sim).inventory.slots.some((x) => x?.itemId === 'cooked_meat')).toBe(true);
  });

  it('round-trips the world through the save format', () => {
    const { sim: s0, ctx, island } = world();
    let sim = give(s0, [{ itemId: 'branch', quantity: 4 }, { itemId: 'stone', quantity: 2 }]);
    sim = run(sim, ctx, { type: 'craft:request', recipeId: 'campfire' }).sim;
    sim = stepFor(sim, ctx, 30, 1).sim;
    const worldSim: WorldSim = { islands: { [sim.islandId]: sim }, knownIslandIds: ['island_0', 'island_1'], lockedIslandIds: [] };
    const save = toWorldSave(worldSim, { worldId: 'w1', name: 'Test', seed: 4242, hostUserId: 'u1', createdAt: 1, now: 2, metadataFor: () => island.metadata, activeIslandId: sim.islandId }, content);
    const parsed = migrateWorldSave(JSON.parse(JSON.stringify(save)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const restored = applyWorldSave({
      save: parsed.save,
      content,
      knownIslandIds: ['island_0', 'island_1'],
      createIsland: (m) => createIslandSim({ islandId: m.islandId, widthTiles: m.widthTiles, heightTiles: m.heightTiles, spawnTile: m.spawnTile, resources: island.resources, enemyZones: m.enemyZones }, content),
    });
    const back = restored.islands[sim.islandId];
    expect(back).toBeDefined();
    if (!back) return;
    expect(back.clock).toEqual(sim.clock);
    expect(player(back).inventory).toEqual(player(sim).inventory);
    expect(player(back).milestoneIds).toEqual(player(sim).milestoneIds);
    expect(player(back).vitals).toEqual(player(sim).vitals);
  });
});

describe('island travel (M7)', () => {
  it('sails the party and the raft to the second island, saving the source first (scenario 11)', () => {
    const host = new WorldHost({ seed: 777, startTemplateId: 'hearth_isle', islandPlan: LEGACY_ISLAND_PLAN });
    host.addPlayer({ id: PLAYER, userId: 'u1', characterId: 'rowan', displayName: 'R' });
    host.addPlayer({ id: 'p2', userId: 'u2', characterId: 'mira', displayName: 'M' });
    const first = host.world.islands.island_0;
    expect(first).toBeDefined();
    if (!first) return;
    const env = host.ctx.env('island_0');
    if (!env) throw new Error('no env');
    // a raft dock must sit on a shoreline dock tile
    const dockTile = env.dockTiles[0];
    expect(dockTile).toBeDefined();
    if (!dockTile) return;
    const grass = { tx: Math.floor(first.spawn.x / 32), ty: Math.floor(first.spawn.y / 32) };
    let r = host.apply({ commandId: 'kit', playerId: PLAYER, command: { type: 'structure:place', structureId: 'raft_dock', tile: grass, rotation: 0 } });
    expect(r.reason === 'INVALID_PLACEMENT' || r.reason === 'INSUFFICIENT_INGREDIENTS').toBe(true);
    // stand next to the dock tile with a kit and place it there
    const arrival = arrivalPoint(first, env, host.content);
    const standing = { x: dockTile.tx * 32 + 16, y: dockTile.ty * 32 + 16 };
    host.world = { ...host.world, islands: { ...host.world.islands, island_0: give({ ...first, players: { ...first.players, [PLAYER]: { ...player(first), position: standing } } }, [{ itemId: 'raft_kit', quantity: 1 }]) } };
    r = host.apply({ commandId: 'dock', playerId: PLAYER, command: { type: 'structure:place', structureId: 'raft_dock', tile: arrival.origin, rotation: arrival.rotation } });
    expect(r.accepted).toBe(true);
    const dockId = r.events.find((e): e is Extract<SimEvent, { type: 'structure:placed' }> => e.type === 'structure:placed')?.structureEntityId;
    expect(dockId).toBeDefined();
    if (!dockId) return;
    expect(host.player(PLAYER)?.milestoneIds).toContain('raft_built');
    const bad = host.apply({ commandId: 't0', playerId: PLAYER, command: { type: 'island:travel', dockEntityId: dockId, destinationIslandId: 'island_9' } });
    expect(bad.reason).toBe('INVALID_DESTINATION');
    const saveBefore = host.toSave({ worldId: 'w', name: 'n', seed: 777, hostUserId: 'u1', createdAt: 0, now: 1, activeIslandId: 'island_0' });
    expect(saveBefore.islands).toHaveLength(1);
    expect(saveBefore.islands[0]?.structures.some((s) => s.structureId === 'raft_dock')).toBe(true);
    const sail = host.apply({ commandId: 't1', playerId: PLAYER, command: { type: 'island:travel', dockEntityId: dockId, destinationIslandId: 'island_1' } });
    expect(sail.accepted).toBe(true);
    expect(sail.events[0]?.type).toBe('island:transition');
    expect(host.playerIsland(PLAYER)).toBe('island_1');
    expect(host.playerIsland('p2')).toBe('island_1');
    expect(host.player(PLAYER)?.milestoneIds).toContain('second_island_reached');
    expect(sail.events.filter((e) => e.type === 'player:milestone')).toHaveLength(2);
    const second = host.world.islands.island_1;
    expect(second).toBeDefined();
    if (!second) return;
    expect(Object.values(second.structures).some((s) => s.structureId === 'raft_dock')).toBe(true);
    expect(Object.values(host.world.islands.island_0?.structures ?? {}).some((s) => s.structureId === 'raft_dock')).toBe(false);
    expect(Object.keys(second.enemies).length).toBeGreaterThan(0);
    // the second island gates new resources (greenveil: herbs, iron)
    const nodeIds = new Set(Object.values(second.nodes).map((n) => n.nodeId));
    expect(nodeIds.has('iron_vein') || nodeIds.has('herb_patch')).toBe(true);
    // duplicate travel command is ignored
    const dup = host.apply({ commandId: 't1', playerId: PLAYER, command: { type: 'island:travel', dockEntityId: dockId, destinationIslandId: 'island_0' } });
    expect(dup.reason).toBe('DUPLICATE_COMMAND');
    // save now holds both islands and the players on the second
    const saveAfter = host.toSave({ worldId: 'w', name: 'n', seed: 777, hostUserId: 'u1', createdAt: 0, now: 2, activeIslandId: 'island_1' }, saveBefore);
    expect(saveAfter.islands.map((i) => i.metadata.islandId).sort()).toEqual(['island_0', 'island_1']);
    expect(saveAfter.players.every((p) => p.state.islandId === 'island_1')).toBe(true);
    const reloaded = new WorldHost({ seed: 777, startTemplateId: 'hearth_isle', save: saveAfter });
    expect(reloaded.playerIsland(PLAYER)).toBe('island_1');
    expect(Object.values(reloaded.world.islands.island_1?.structures ?? {}).some((s) => s.structureId === 'raft_dock')).toBe(true);
  });
});

describe('combat loop (M5)', () => {
  function withEnemyNextToPlayer(seed = 99) {
    const { sim: s0, ctx } = world(seed);
    let sim = spawnEnemiesForZones({ sim: s0, content, random: ctx.random, isBlocked: ctx.isBlocked });
    expect(Object.keys(sim.enemies).length).toBeGreaterThan(0);
    const p = player(sim);
    const info = content.enemy('gloam_mite');
    if (!info) throw new Error('no mite');
    const mite = createEnemy({ id: 'island_0:enemy:test', enemyId: 'gloam_mite', zoneId: sim.zones[0]?.id ?? 'z', position: { x: p.position.x + 30, y: p.position.y }, info });
    sim = { ...sim, enemies: { ...sim.enemies, [mite.id]: mite } };
    return { sim, ctx, mite };
  }

  it('attacks in an arc with a cooldown, kills the enemy and drops loot (scenario 8)', () => {
    let { sim, ctx } = withEnemyNextToPlayer();
    const facingAway = run(sim, ctx, { type: 'player:attack', facing: 'w' });
    expect(facingAway.accepted).toBe(true);
    expect(facingAway.events.some((e) => e.type === 'enemy:damaged')).toBe(false);
    sim = stepFor(facingAway.sim, ctx, ATTACK_COOLDOWN_SECONDS + 0.1).sim;
    const first = run(sim, ctx, { type: 'player:attack', facing: 'e' });
    expect(first.events.some((e) => e.type === 'enemy:damaged' && e.enemyEntityId === 'island_0:enemy:test')).toBe(true);
    const spam = run(first.sim, ctx, { type: 'player:attack', facing: 'e' });
    expect(spam.accepted).toBe(false);
    expect(spam.reason).toBe('COOLDOWN');
    sim = first.sim;
    let died: Extract<SimEvent, { type: 'enemy:died' }> | undefined;
    for (let i = 0; i < 20 && !died; i += 1) {
      sim = stepFor(sim, ctx, ATTACK_COOLDOWN_SECONDS + 0.1).sim;
      const mite = sim.enemies['island_0:enemy:test'];
      if (mite) sim = { ...sim, enemies: { ...sim.enemies, [mite.id]: { ...mite, position: { x: player(sim).position.x + 30, y: player(sim).position.y } } } };
      const r = run(sim, ctx, { type: 'player:attack', facing: 'e' });
      sim = r.sim;
      died = r.events.find((e): e is Extract<SimEvent, { type: 'enemy:died' }> => e.type === 'enemy:died');
    }
    expect(died).toBeDefined();
    expect(sim.enemies['island_0:enemy:test']?.ai).toBe('dead');
    expect(player(sim).milestoneIds).toContain('first_enemy_defeated');
    if (died && died.drops.length > 0) {
      const cache = Object.values(sim.deathCaches).find((c) => c.items === died?.drops);
      expect(cache).toBeDefined();
    }
  });

  it('dodging costs stamina and is refused when exhausted', () => {
    const { sim, ctx } = world();
    const ok = run(sim, ctx, { type: 'player:dodge', direction: { x: 1, y: 0 } });
    expect(ok.accepted).toBe(true);
    expect(player(ok.sim).vitals.stamina).toBe(BALANCE.stamina.max - BALANCE.stamina.dodgeCost);
    const tired = { ...sim, players: { ...sim.players, [PLAYER]: { ...player(sim), vitals: { ...player(sim).vitals, stamina: 5 } } } };
    const no = run(tired, ctx, { type: 'player:dodge', direction: { x: 1, y: 0 } });
    expect(no.reason).toBe('INSUFFICIENT_STAMINA');
  });

  it('enemy telegraphs, hits, kills the player; respawn waits for the timer then returns at the respawn point', () => {
    let { sim, ctx } = withEnemyNextToPlayer();
    const weak = { ...player(sim), vitals: { ...player(sim).vitals, health: 10 } };
    sim = { ...sim, players: { ...sim.players, [PLAYER]: weak } };
    const events: SimEvent[] = [];
    let after = sim;
    for (let t = 0; t < 20 && !events.some((e) => e.type === 'player:died'); t += 0.05) {
      const r = stepSim(after, 0.05, ctx);
      after = r.sim;
      events.push(...r.events);
    }
    const types = events.map((e) => e.type);
    expect(types.indexOf('enemy:telegraph')).toBeGreaterThanOrEqual(0);
    expect(types.indexOf('enemy:telegraph')).toBeLessThan(types.indexOf('player:damaged'));
    expect(types).toContain('player:died');
    const dead = after.players[PLAYER];
    expect(dead?.lifeState).toBe('dead');
    const early = run(after, ctx, { type: 'player:respawn' });
    expect(early.reason).toBe('COOLDOWN');
    const movedWhileDead = run(after, ctx, { type: 'player:attack', facing: 'e' });
    expect(movedWhileDead.reason).toBe('NOT_ALIVE');
    const later = stepFor(after, ctx, BALANCE.death.respawnDelaySeconds + 0.2).sim;
    const back = run(later, ctx, { type: 'player:respawn' });
    expect(back.accepted).toBe(true);
    const p = player(back.sim);
    expect(p.lifeState).toBe('alive');
    expect(p.vitals.health).toBe(BALANCE.health.max);
    expect(p.position).toEqual(p.respawnPoint.position);
    expect(p.position).toEqual(tileCenter(Math.floor(sim.spawn.x / 32), Math.floor(sim.spawn.y / 32)));
  });
});
