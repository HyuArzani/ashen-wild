import { describe, expect, it } from 'vitest';
import type { DeathCacheSim, SimEnemy, SimPlayer, StructureState } from '@ashen/game-core';
import type { DeltaSnapshot, IslandSnapshot } from '@ashen/protocol';
import { applyDeltaToMirror, applyEventToMirror, interpolate, mirrorFromSnapshot, pushSample, reconcilePosition } from './mirror';

const player = (id: string, overrides: Partial<SimPlayer> = {}): SimPlayer => ({
  id,
  userId: `user-${id}`,
  characterId: 'rowan',
  displayName: id,
  islandId: 'island_0',
  position: { x: 100, y: 100 },
  facing: 's',
  vitals: { health: 100, hunger: 100, stamina: 100 },
  lifeState: 'alive',
  inventory: { slots: [], hotbar: [] },
  equipment: { main_hand: null, body: null },
  unlockedRecipeIds: [],
  unlockedSkillIds: [],
  skillPoints: 0,
  respawnPoint: { islandId: 'island_0', position: { x: 100, y: 100 } },
  checkpoint: { islandId: 'island_0', kind: 'spawn', entityId: null },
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
  lastDamagedAt: 0,
  ...overrides,
});

const enemy = (id: string, overrides: Partial<SimEnemy> = {}): SimEnemy => ({
  id,
  enemyId: 'ash_boar',
  position: { x: 300, y: 300 },
  facing: 'w',
  health: 40,
  ai: 'idle',
  targetPlayerId: null,
  leashOrigin: { x: 300, y: 300 },
  zoneId: 'z0',
  stateUntil: 0,
  attackReadyAt: 0,
  attack: null,
  attackDir: { x: 0, y: 0 },
  attackLanded: false,
  attackOrigin: { x: 0, y: 0 },
  respawnAt: null,
  lastHitAt: 0,
  patrolTarget: null,
  ...overrides,
});

const structure = (id: string, overrides: Partial<StructureState> = {}): StructureState => ({ id, structureId: 'campfire', ownerPlayerId: 'me', tile: { tx: 4, ty: 4 }, rotation: 0, ...overrides });

const cache = (id: string): DeathCacheSim => ({ id, ownerPlayerId: 'me', position: { x: 50, y: 50 }, items: [{ itemId: 'wood', quantity: 2 }], expiresAt: 500, recovered: false });

const snapshot = (): IslandSnapshot => ({
  tick: 10,
  island: { islandId: 'island_0', templateId: 'hearth_isle', generatorVersion: 1, attempt: 0, widthTiles: 64, heightTiles: 48, spawnTile: { tx: 3, ty: 3 }, dockTiles: [], pois: [], enemyZones: [] },
  worldSeconds: 12,
  clock: { day: 0, secondsIntoCycle: 12 },
  weather: 'clear',
  players: [player('me'), player('other', { position: { x: 200, y: 200 } })],
  enemies: [enemy('e1')],
  resourceNodes: [{ id: 'n1', nodeId: 'pine_tree', tile: { tx: 5, ty: 5 }, harvestsRemaining: 3, regrowAtWorldSeconds: null }],
  structures: [structure('s1', { storage: [null, null] })],
  deathCaches: [cache('c1')],
  healingZones: [],
  discovery: { islandId: 'island_0', cellSizeTiles: 4, cellsWide: 16, cellsHigh: 12, discoveredBits: '', discoveredPoiIds: [] },
});

describe('mirrorFromSnapshot', () => {
  it('keys entities by id and derives bounds and spawn from island metadata', () => {
    const m = mirrorFromSnapshot(snapshot());
    expect(m.islandId).toBe('island_0');
    expect(m.bounds).toEqual({ widthTiles: 64, heightTiles: 48 });
    expect(m.spawn).toEqual({ x: 3 * 32 + 16, y: 3 * 32 + 16 });
    expect(Object.keys(m.players).sort()).toEqual(['me', 'other']);
    expect(m.enemies.e1?.enemyId).toBe('ash_boar');
    expect(m.nodes.n1?.harvestsRemaining).toBe(3);
    expect(m.structures.s1?.storage).toEqual([null, null]);
    expect(m.deathCaches.c1?.items).toHaveLength(1);
    expect(m.zones).toEqual([]);
    expect(m.worldSeconds).toBe(12);
    expect(m.nextSerial).toBe(0);
  });
});

describe('applyDeltaToMirror', () => {
  const delta = (): DeltaSnapshot => ({
    tick: 11,
    worldSeconds: 12.5,
    clock: { day: 0, secondsIntoCycle: 12.5 },
    self: player('me', { position: { x: 999, y: 999 }, facing: 'n', vitals: { health: 40, hunger: 90, stamina: 10 }, skillPoints: 2 }),
    players: [{ id: 'other', position: { x: 250, y: 260 }, facing: 'e', vitals: { health: 70, hunger: 50, stamina: 50 }, lifeState: 'alive', gather: null }],
    enemies: [{ id: 'e1', position: { x: 310, y: 290 }, facing: 'n', health: 25, ai: 'detect', attack: null, attackDir: { x: 0, y: 0 }, stateUntil: 0 }],
    removedEntityIds: ['c1'],
  });

  it('applies self vitals but keeps the predicted position and facing', () => {
    const m = applyDeltaToMirror(mirrorFromSnapshot(snapshot()), delta(), 'me');
    expect(m.players.me?.vitals.health).toBe(40);
    expect(m.players.me?.skillPoints).toBe(2);
    expect(m.players.me?.position).toEqual({ x: 100, y: 100 });
    expect(m.players.me?.facing).toBe('s');
    expect(m.worldSeconds).toBe(12.5);
  });

  it('applies remote player and enemy positions and removes listed entities', () => {
    const m = applyDeltaToMirror(mirrorFromSnapshot(snapshot()), delta(), 'me');
    expect(m.players.other?.position).toEqual({ x: 250, y: 260 });
    expect(m.players.other?.vitals.health).toBe(70);
    expect(m.enemies.e1?.position).toEqual({ x: 310, y: 290 });
    expect(m.enemies.e1?.ai).toBe('detect');
    expect(m.enemies.e1?.zoneId).toBe('z0');
    expect(m.deathCaches.c1).toBeUndefined();
  });
});

describe('applyEventToMirror', () => {
  const base = () => mirrorFromSnapshot(snapshot());

  it('replaces harvested and regrown nodes exactly', () => {
    const harvested = { id: 'n1', nodeId: 'pine_tree', tile: { tx: 5, ty: 5 }, harvestsRemaining: 0, regrowAtWorldSeconds: 300 };
    let m = applyEventToMirror(base(), { type: 'node:harvested', playerId: 'me', nodeEntityId: 'n1', granted: [], depleted: true, node: harvested }, 'me');
    expect(m.nodes.n1).toEqual(harvested);
    const regrown = { ...harvested, harvestsRemaining: 3, regrowAtWorldSeconds: null };
    m = applyEventToMirror(m, { type: 'node:regrown', nodeEntityId: 'n1', node: regrown }, 'me');
    expect(m.nodes.n1).toEqual(regrown);
  });

  it('adds placed structures and replaces storage', () => {
    let m = applyEventToMirror(base(), { type: 'structure:placed', playerId: 'me', structureEntityId: 's2', structureId: 'workbench', structure: structure('s2', { structureId: 'workbench' }) }, 'me');
    expect(m.structures.s2?.structureId).toBe('workbench');
    m = applyEventToMirror(m, { type: 'structure:storage', structureEntityId: 's1', storage: [{ itemId: 'wood', quantity: 5 }, null] }, 'me');
    expect(m.structures.s1?.storage).toEqual([{ itemId: 'wood', quantity: 5 }, null]);
    expect(m.structures.s1?.tile).toEqual({ tx: 4, ty: 4 });
  });

  it('tracks enemies and caches', () => {
    let m = applyEventToMirror(base(), { type: 'enemy:spawned', enemyEntityId: 'e2', enemy: enemy('e2') }, 'me');
    expect(Object.keys(m.enemies).sort()).toEqual(['e1', 'e2']);
    m = applyEventToMirror(m, { type: 'enemy:died', enemyEntityId: 'e1', drops: [], byPlayerId: 'me', position: { x: 0, y: 0 } }, 'me');
    expect(m.enemies.e1?.ai).toBe('dead');
    m = applyEventToMirror(m, { type: 'cache:created', cache: cache('c2') }, 'me');
    expect(m.deathCaches.c2).toBeDefined();
    m = applyEventToMirror(m, { type: 'cache:recovered', cacheId: 'c1', playerId: 'me', items: [] }, 'me');
    expect(m.deathCaches.c1).toBeUndefined();
    m = applyEventToMirror(m, { type: 'cache:expired', cacheId: 'c2' }, 'me');
    expect(m.deathCaches.c2).toBeUndefined();
  });

  it('updates remote life state on death and respawn', () => {
    let m = applyEventToMirror(base(), { type: 'player:died', playerId: 'other', cacheId: null }, 'me');
    expect(m.players.other?.lifeState).toBe('dead');
    m = applyEventToMirror(m, { type: 'player:respawned', playerId: 'other', position: { x: 7, y: 8 } }, 'me');
    expect(m.players.other?.lifeState).toBe('alive');
    expect(m.players.other?.position).toEqual({ x: 7, y: 8 });
  });

  it('island:transition removes other players but never the local one', () => {
    const m = applyEventToMirror(base(), { type: 'island:transition', playerIds: ['me', 'other'], fromIslandId: 'island_0', toIslandId: 'island_1' }, 'me');
    expect(Object.keys(m.players)).toEqual(['me']);
  });

  it('session joins and leaves add and remove players', () => {
    let m = applyEventToMirror(base(), { type: 'player:joined', player: player('third') }, 'me');
    expect(m.players.third).toBeDefined();
    m = applyEventToMirror(m, { type: 'player:left', playerId: 'third', reason: 'quit' }, 'me');
    expect(m.players.third).toBeUndefined();
  });

  it('leaves the mirror untouched for render-only events', () => {
    const before = base();
    expect(applyEventToMirror(before, { type: 'player:damaged', playerId: 'me', amount: 5, sourceEntityId: null }, 'me')).toBe(before);
  });
});

describe('interpolate', () => {
  it('stays between the two samples and clamps at the newest', () => {
    const track = pushSample(pushSample(undefined, { t: 1, position: { x: 0, y: 0 } }), { t: 2, position: { x: 100, y: 50 } });
    expect(interpolate(track, 1.5)).toEqual({ x: 50, y: 25 });
    expect(interpolate(track, 0.5)).toEqual({ x: 0, y: 0 });
    expect(interpolate(track, 3)).toEqual({ x: 100, y: 50 });
  });

  it('snaps on long jumps', () => {
    const track = pushSample(pushSample(undefined, { t: 1, position: { x: 0, y: 0 } }), { t: 2, position: { x: 1000, y: 0 } });
    expect(interpolate(track, 1.1)).toEqual({ x: 1000, y: 0 });
  });
});

describe('reconcilePosition', () => {
  it('moves a quarter of the way for small errors and snaps for large ones', () => {
    expect(reconcilePosition({ x: 0, y: 0 }, { x: 40, y: 0 })).toEqual({ x: 10, y: 0 });
    expect(reconcilePosition({ x: 0, y: 0 }, { x: 100, y: 0 })).toEqual({ x: 100, y: 0 });
    const same = { x: 5, y: 5 };
    expect(reconcilePosition(same, { x: 5, y: 5 })).toBe(same);
  });
});
