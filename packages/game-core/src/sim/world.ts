import type { TileCoord } from '../ids';
import { tileCenter } from '../movement';
import type { StructureState } from '../state';
import { footprintCenter, footprintTiles, validatePlacement } from '../structures';
import { BALANCE } from '../constants';
import { resolveCheckpoint, withCheckpoint, type WaystoneSite } from './checkpoint';
import { applyCommand, respawnedPlayer, STRUCTURE_INTERACT_RANGE, type ApplyResult, type SimCommand, type SimCommandEnvelope, type SimContext } from './commands';
import type { SimContent } from './content';
import type { IslandHazards } from './hazard-rules';
import type { IslandSim, SimEvent, SimPlayer, SimRejectReason } from './state';
import type { BossWorldState } from './boss-state';
import { stepSim } from './step';
import { grantMilestone } from './milestones';
import { removeItems } from '../inventory';
import { bossWorldView, defeatedGuardianIds, deliverRelic, requiredRelicIds, settleBossDefeats, stepBossWorld, type IslandBossSites } from './boss-world';

/**
 * A world is a set of islands sharing one clock. Players live on exactly
 * one island at a time; travel (02 §Travel, 04 §Island transitions) moves
 * the whole party and their raft from one dock to another.
 */

export interface WorldSim {
  islands: Record<string, IslandSim>;
  /** Islands the party may sail to now, in order. Generation is the host's job. */
  knownIslandIds: readonly string[];
  /** M13: islands in the plan that cannot be sailed to yet (the final island until two guardians fall). Travel to one is DESTINATION_LOCKED. */
  lockedIslandIds: readonly string[];
  /** M14: guardians, roaming schedule, Final Gate and Warden flags (persisted as the save's `bosses`). Absent until the host rolls it. */
  bosses?: BossWorldState;
}

/**
 * M13 final island dock (02 §19): hidden until two guardians are defeated. M14 (D7): on. A world saved with it off (finalDockUnlocked)
 * stays unlocked; otherwise `settleWorldBosses` unlocks the final island when the second guardian falls.
 */
export const FINAL_DOCK_GATE_ENABLED = true;
export const FINAL_DOCK_GUARDIANS_REQUIRED = 2;

/** True once enough guardians are defeated. */
export const finalDockUnlocked = (defeatedGuardians: number): boolean => defeatedGuardians >= FINAL_DOCK_GUARDIANS_REQUIRED;

/**
 * Islands locked at world creation or load: the plan's last island when the gate is on, the plan has the 3 or more islands of a
 * rolled archipelago (a legacy 2-island world has no final island) and it has not been unlocked already. Pure.
 */
export function initialLockedIslandIds(plan: readonly { islandId: string }[], options: { gateEnabled?: boolean; alreadyUnlocked?: boolean } = {}): string[] {
  const enabled = options.gateEnabled ?? FINAL_DOCK_GATE_ENABLED;
  const last = plan[plan.length - 1];
  if (!enabled || options.alreadyUnlocked === true || plan.length < 3 || !last) return [];
  return [last.islandId];
}

/** Makes a locked island sailable (appended to the known list). Returns the same world object when nothing changed, so callers can tell. Pure. */
export function unlockIsland(world: WorldSim, islandId: string): WorldSim {
  if (!world.lockedIslandIds.includes(islandId)) return world;
  return {
    ...world,
    lockedIslandIds: world.lockedIslandIds.filter((id) => id !== islandId),
    knownIslandIds: world.knownIslandIds.includes(islandId) ? world.knownIslandIds : [...world.knownIslandIds, islandId],
  };
}

/** Static per-island facts the rules need; built by the host from worldgen output. */
export interface IslandEnv {
  isBlocked: (tx: number, ty: number) => boolean;
  isBuildable: (tx: number, ty: number) => boolean;
  isDock: (tx: number, ty: number) => boolean;
  dockTiles: readonly TileCoord[];
  spawnTile: TileCoord;
  /** Waystone POIs on the island, with the position a player stands at to use each. */
  waystones: readonly WaystoneSite[];
  /** M13: hazard sites and ambient cold. Absent = none. */
  hazards?: IslandHazards;
  /** M14: lair, gate and roaming habitats (absent below generator v3: no bosses there). */
  bossSites?: IslandBossSites;
}

export interface WorldContext {
  content: SimContent;
  random: () => number;
  ledger: SimContext['ledger'];
  env: (islandId: string) => IslandEnv | undefined;
  /** Returns the island sim, generating it on first visit, or null if the id is unknown. */
  ensureIsland: (world: WorldSim, islandId: string) => IslandSim | null;
}

export type WorldCommand = SimCommand | { type: 'island:travel'; dockEntityId: string; destinationIslandId: string };

/**
 * M14: socket the relic in `hotbarSlot` into the Final Gate POI `gateEntityId` (05 §15). Kept out of `WorldCommand` so existing
 * exhaustive switches over it still compile; envelopes accept both. Wire command: protocol `gate:deliver`.
 */
export type GateCommand = { type: 'gate:deliver'; gateEntityId: string; hotbarSlot: number };

/** M14: why the gate refused a relic (protocol reject reasons of the same names). */
export type GateRejectReason = 'NOT_A_RELIC' | 'RELIC_NOT_REQUIRED' | 'RELIC_ALREADY_DELIVERED' | 'GATE_ALREADY_OPEN';
export type WorldRejectReason = SimRejectReason | GateRejectReason;

export interface WorldCommandEnvelope {
  commandId: string;
  playerId: string;
  command: WorldCommand | GateCommand;
}

export interface WorldApplyResult extends Omit<ApplyResult, 'reason'> {
  world: WorldSim;
  islandId: string | null;
  reason: WorldRejectReason | null;
}

export function islandContext(ctx: WorldContext, islandId: string): SimContext | null {
  const env = ctx.env(islandId);
  if (!env) return null;
  return { content: ctx.content, random: ctx.random, ledger: ctx.ledger, isBlocked: env.isBlocked, isBuildable: env.isBuildable, isDock: env.isDock, waystones: env.waystones, ...(env.hazards ? { hazards: env.hazards } : {}) };
}

export function findPlayerIsland(world: WorldSim, playerId: string): string | null {
  for (const [id, island] of Object.entries(world.islands)) if (playerId in island.players) return id;
  return null;
}

export function applyWorldCommand(world: WorldSim, env: WorldCommandEnvelope, ctx: WorldContext): WorldApplyResult {
  const islandId = findPlayerIsland(world, env.playerId);
  const rejected = (reason: WorldRejectReason): WorldApplyResult => ({
    world,
    islandId,
    sim: islandId ? (world.islands[islandId] as IslandSim) : emptyIsland(),
    events: [{ type: 'command:rejected', playerId: env.playerId, commandId: env.commandId, reason }],
    accepted: false,
    reason,
  });
  if (!islandId) return rejected('INVALID_TARGET');
  if (env.command.type === 'player:respawn') return respawnCommand(world, islandId, env, ctx);
  const sim = world.islands[islandId];
  const simCtx = islandContext(ctx, islandId);
  if (!sim || !simCtx) return rejected('INVALID_TARGET');
  if (env.command.type === 'island:travel') return travel(world, islandId, env, env.command, ctx, simCtx);
  if (env.command.type === 'gate:deliver') {
    const g = deliverAtGate(world, islandId, sim, env.playerId, env.command, ctx);
    if ('reason' in g) return rejected(g.reason);
    return { world: g.world, islandId, sim: g.world.islands[islandId] as IslandSim, events: g.events, accepted: true, reason: null };
  }
  const r = applyCommand(sim, { commandId: env.commandId, playerId: env.playerId, command: env.command } satisfies SimCommandEnvelope, simCtx);
  // a swing can defeat a boss: its world consequences (defeat time, relic flag, dock unlock) settle at once
  const settled = settleWorldBosses({ ...world, islands: { ...world.islands, [islandId]: r.sim } }, r.events.map((event) => ({ islandId, event })), ctx);
  return { ...r, events: [...r.events, ...settled.events.map((e) => e.event)], world: settled.world, sim: settled.world.islands[islandId] as IslandSim, islandId };
}

/**
 * M14: applies `boss:defeated` events to the world's boss state and unlocks the final island once two guardians have fallen
 * (FINAL_DOCK_GUARDIANS_REQUIRED). Emits `world:bosses` when the state changed. The caller notices the unlock by the known list.
 */
export function settleWorldBosses(world: WorldSim, events: { islandId: string; event: SimEvent }[], ctx: WorldContext): { world: WorldSim; events: { islandId: string; event: SimEvent }[] } {
  if (!world.bosses || !events.some((e) => e.event.type === 'boss:defeated')) return { world, events: [] };
  const s = settleBossDefeats(world, events, ctx);
  if (!s.changed) return { world, events: [] };
  let next = s.world;
  const finalId = next.bosses?.finalIslandId ?? null;
  if (finalId && next.bosses && finalDockUnlocked(defeatedGuardianIds(next.bosses).length)) next = unlockIsland(next, finalId);
  const view = bossWorldView(next, ctx);
  const at = events[0]?.islandId ?? '';
  return { world: next, events: view ? [{ islandId: at, event: { type: 'world:bosses', bosses: view } }] : [] };
}

function deliverAtGate(world: WorldSim, islandId: string, sim: IslandSim, playerId: string, cmd: GateCommand, ctx: WorldContext): { world: WorldSim; events: SimEvent[] } | { reason: WorldRejectReason } {
  const player = sim.players[playerId];
  const state = world.bosses;
  const bosses = ctx.content.bosses;
  const gate = ctx.env(islandId)?.bossSites?.gate;
  if (!player || player.lifeState !== 'alive') return { reason: 'NOT_ALIVE' };
  if (!state || !bosses || state.finalIslandId !== islandId || !gate || gate.poiId !== cmd.gateEntityId) return { reason: 'INVALID_TARGET' };
  if (Math.hypot(player.position.x - gate.point.x, player.position.y - gate.point.y) > bosses.bossRules.gateDeliveryRangeUnits) return { reason: 'OUT_OF_RANGE' };
  const ref = player.inventory.hotbar[cmd.hotbarSlot];
  const stack = ref === null || ref === undefined ? undefined : player.inventory.slots[ref];
  const itemId = stack ? stack.itemId : null;
  const r = deliverRelic(state, bosses, itemId, (id) => bosses.bossOfRelic(id) !== null);
  if (!r.ok) return { reason: r.reason };
  const inventory = removeItems(player.inventory, [{ itemId: r.relicItemId, quantity: 1 }]);
  if (!inventory) return { reason: 'NOT_A_RELIC' };
  const nextSim: IslandSim = { ...sim, players: { ...sim.players, [playerId]: { ...player, inventory } } };
  const next: WorldSim = { ...world, bosses: r.state, islands: { ...world.islands, [islandId]: nextSim } };
  const events: SimEvent[] = [{ type: 'relic:delivered', playerId, itemId: r.relicItemId, deliveredRelicIds: [...r.state.deliveredRelicIds], requiredRelicIds: requiredRelics(r.state, ctx) }];
  if (r.opened) events.push({ type: 'gate:opened', islandId, gateEntityId: gate.poiId });
  const view = bossWorldView(next, ctx);
  if (view) events.push({ type: 'world:bosses', bosses: view });
  return { world: next, events };
}

const requiredRelics = (state: BossWorldState, ctx: WorldContext): string[] => (ctx.content.bosses ? requiredRelicIds(state, ctx.content.bosses) : []);

function travel(world: WorldSim, fromId: string, env: WorldCommandEnvelope, cmd: Extract<WorldCommand, { type: 'island:travel' }>, ctx: WorldContext, simCtx: SimContext): WorldApplyResult {
  const sim = world.islands[fromId] as IslandSim;
  const player = sim.players[env.playerId] as SimPlayer;
  const fail = (reason: ApplyResult['reason'] & string): WorldApplyResult => ({ world, islandId: fromId, sim, events: [{ type: 'command:rejected', playerId: env.playerId, commandId: env.commandId, reason }], accepted: false, reason });
  if (ctx.ledger.has(env.commandId)) return fail('DUPLICATE_COMMAND');
  if (player.lifeState !== 'alive') return fail('NOT_ALIVE');
  const dock = sim.structures[cmd.dockEntityId];
  const dockInfo = dock ? ctx.content.structure(dock.structureId) : undefined;
  if (!dock || !dockInfo || !dockInfo.functions.includes('travel')) return fail('INVALID_TARGET');
  const centre = footprintCenter(dock.tile, dockInfo.footprint, dock.rotation);
  if (Math.hypot(centre.x - player.position.x, centre.y - player.position.y) > STRUCTURE_INTERACT_RANGE) return fail('OUT_OF_RANGE');
  if (world.lockedIslandIds.includes(cmd.destinationIslandId)) return fail('DESTINATION_LOCKED');
  if (cmd.destinationIslandId === fromId || !world.knownIslandIds.includes(cmd.destinationIslandId)) return fail('INVALID_DESTINATION');
  const destination = ctx.ensureIsland(world, cmd.destinationIslandId);
  const destEnv = ctx.env(cmd.destinationIslandId);
  if (!destination || !destEnv) return fail('INVALID_DESTINATION');
  ctx.ledger.remember(env.commandId);

  // the whole party sails; the raft moves with them (ASSUMPTION: one raft per world)
  const movingIds = Object.keys(sim.players);
  const arrival = arrivalPoint(destination, destEnv, ctx.content);
  const landing = tileCenter(arrival.standTile.tx, arrival.standTile.ty);
  let dest: IslandSim = { ...destination, players: { ...destination.players }, structures: { ...destination.structures }, nextSerial: destination.nextSerial };
  const raftId = `${dest.islandId}:structure:${dest.nextSerial}`;
  dest = {
    ...dest,
    nextSerial: dest.nextSerial + 1,
    structures: { ...dest.structures, [raftId]: { id: raftId, ownerPlayerId: dock.ownerPlayerId, structureId: dock.structureId, tile: arrival.origin, rotation: arrival.rotation } },
  };
  const events: SimEvent[] = [{ type: 'island:transition', playerIds: movingIds, fromIslandId: fromId, toIslandId: dest.islandId }];
  for (const id of movingIds) {
    const p = sim.players[id] as SimPlayer;
    // checkpoints are per player (M11): sailing never moves them
    let moved: SimPlayer = { ...p, islandId: dest.islandId, position: { ...landing }, gather: null };
    if (dest.islandId !== world.knownIslandIds[0]) {
      const m = grantMilestone(moved, 'second_island_reached', ctx.content);
      moved = m.player;
      events.push(...m.events);
    }
    dest.players[id] = moved;
  }
  const sourceStructures = { ...sim.structures };
  delete sourceStructures[dock.id];
  const source: IslandSim = { ...sim, players: {}, structures: sourceStructures };
  const next: WorldSim = { ...world, islands: { ...world.islands, [fromId]: source, [dest.islandId]: dest } };
  return { world: next, islandId: dest.islandId, sim: dest, events, accepted: true, reason: null };
}

/** Where the raft moors and the party stands on arrival: beside the first dock tile with a free footprint, else the island spawn. */
export function arrivalPoint(island: IslandSim, env: IslandEnv, content: SimContent): { origin: TileCoord; rotation: 0 | 90; standTile: TileCoord } {
  const info = content.structure('raft_dock');
  const footprint = info?.footprint ?? { width: 3, height: 2 };
  const occupied = (tx: number, ty: number): boolean => {
    for (const s of Object.values(island.structures)) {
      const si = content.structure(s.structureId);
      if (si && footprintTiles(s.tile, si.footprint, s.rotation).some((t) => t.tx === tx && t.ty === ty)) return true;
    }
    for (const n of Object.values(island.nodes)) if (n.tile.tx === tx && n.tile.ty === ty) return true;
    return false;
  };
  for (const dockTile of env.dockTiles) {
    for (const rotation of [0, 90] as const) {
      const w = rotation === 90 ? footprint.height : footprint.width;
      const h = rotation === 90 ? footprint.width : footprint.height;
      for (let dy = -h + 1; dy <= 0; dy += 1) {
        for (let dx = -w + 1; dx <= 0; dx += 1) {
          const origin = { tx: dockTile.tx + dx, ty: dockTile.ty + dy };
          const ok = validatePlacement({ player: tileCenter(dockTile.tx, dockTile.ty), origin, structure: info ?? { id: 'raft_dock', footprint, functions: ['travel'], station: null, storageSlots: null, kitItemId: null, lightRadiusUnits: null }, rotation, isBuildable: env.isBuildable, occupied, maxRangeUnits: 1e9 });
          if (!ok.ok) continue;
          const stand = findStandTile(origin, w, h, env);
          if (stand) return { origin, rotation, standTile: stand };
        }
      }
    }
  }
  return { origin: env.dockTiles[0] ?? env.spawnTile, rotation: 0, standTile: env.spawnTile };
}

function findStandTile(origin: TileCoord, w: number, h: number, env: IslandEnv): TileCoord | null {
  const ring: TileCoord[] = [];
  for (let x = origin.tx - 1; x <= origin.tx + w; x += 1) {
    ring.push({ tx: x, ty: origin.ty - 1 });
    ring.push({ tx: x, ty: origin.ty + h });
  }
  for (let y = origin.ty; y < origin.ty + h; y += 1) {
    ring.push({ tx: origin.tx - 1, ty: y });
    ring.push({ tx: origin.tx + w, ty: y });
  }
  return ring.find((t) => !env.isBlocked(t.tx, t.ty) && env.isBuildable(t.tx, t.ty)) ?? ring.find((t) => !env.isBlocked(t.tx, t.ty)) ?? null;
}

/**
 * Respawns a dead player at their checkpoint, moving them to the checkpoint's island when it is not
 * the one they died on (the single player moves; the party stays). Falls back to that island's spawn
 * and rewrites the stored checkpoint when the entity is gone. Returns null when nothing can be resolved.
 */
function respawnAtCheckpoint(world: WorldSim, fromId: string, playerId: string, ctx: WorldContext): { world: WorldSim; islandId: string; events: SimEvent[] } | null {
  const source = world.islands[fromId];
  const player = source?.players[playerId];
  if (!source || !player) return null;
  let target = player.checkpoint.islandId;
  let destSim: IslandSim | null = world.islands[target] ?? ctx.ensureIsland(world, target);
  if (!destSim) {
    target = fromId;
    destSim = source;
  }
  const resolved = resolveCheckpoint(destSim, { ...player.checkpoint, islandId: target }, ctx.env(target)?.waystones ?? [], ctx.content);
  const respawned: SimPlayer = { ...respawnedPlayer(withCheckpoint(player, resolved)), islandId: target, position: { ...resolved.position } };
  const events: SimEvent[] = [];
  const islands = { ...world.islands };
  if (target === fromId) {
    islands[fromId] = { ...source, players: { ...source.players, [playerId]: respawned } };
  } else {
    const remaining = { ...source.players };
    delete remaining[playerId];
    islands[fromId] = { ...source, players: remaining };
    islands[target] = { ...destSim, players: { ...destSim.players, [playerId]: respawned } };
    events.push({ type: 'island:transition', playerIds: [playerId], fromIslandId: fromId, toIslandId: target });
  }
  events.push({ type: 'player:respawned', playerId, position: { ...resolved.position } });
  return { world: { ...world, islands }, islandId: target, events };
}

function respawnCommand(world: WorldSim, islandId: string, env: WorldCommandEnvelope, ctx: WorldContext): WorldApplyResult {
  const sim = world.islands[islandId] as IslandSim;
  const player = sim.players[env.playerId];
  const fail = (reason: SimRejectReasonLike): WorldApplyResult => ({ world, islandId, sim, events: [{ type: 'command:rejected', playerId: env.playerId, commandId: env.commandId, reason }], accepted: false, reason });
  if (!player || player.lifeState !== 'dead' || player.respawnAt === null || sim.worldSeconds < player.respawnAt) return fail('COOLDOWN');
  const r = respawnAtCheckpoint(world, islandId, env.playerId, ctx);
  if (!r) return fail('INVALID_TARGET');
  return { world: r.world, islandId: r.islandId, sim: r.world.islands[r.islandId] as IslandSim, events: r.events, accepted: true, reason: null };
}

type SimRejectReasonLike = ApplyResult['reason'] & string;

export function stepWorld(world: WorldSim, dt: number, ctx: WorldContext): { world: WorldSim; events: { islandId: string; event: SimEvent }[] } {
  const islands: Record<string, IslandSim> = {};
  const events: { islandId: string; event: SimEvent }[] = [];
  for (const [id, island] of Object.entries(world.islands)) {
    const simCtx = islandContext(ctx, id);
    if (!simCtx) {
      islands[id] = island;
      continue;
    }
    const r = stepSim(island, dt, simCtx);
    islands[id] = r.sim;
    for (const event of r.events) events.push({ islandId: id, event });
  }
  let next: WorldSim = { ...world, islands };
  // players who never confirmed their respawn and whose checkpoint is on another island
  for (const [id, island] of Object.entries(next.islands)) {
    for (const p of Object.values(island.players)) {
      if (p.lifeState !== 'dead' || p.respawnAt === null || p.checkpoint.islandId === id) continue;
      if (island.worldSeconds < p.respawnAt + BALANCE.death.respawnDelaySeconds * 3) continue;
      const moved = respawnAtCheckpoint(next, id, p.id, ctx);
      if (!moved) continue;
      next = moved.world;
      for (const event of moved.events) events.push({ islandId: event.type === 'island:transition' ? id : moved.islandId, event });
    }
  }
  // M14: boss defeats settle into the world state, then the director spawns, respawns and moves bosses
  const settled = settleWorldBosses(next, events, ctx);
  next = settled.world;
  events.push(...settled.events);
  next = stepBossWorld(next, ctx, events);
  return { world: next, events };
}

/** Structures with the travel function within reach of a position. */
export function dockInReach(sim: IslandSim, content: SimContent, position: { x: number; y: number }): StructureState | null {
  for (const s of Object.values(sim.structures)) {
    const info = content.structure(s.structureId);
    if (!info?.functions.includes('travel')) continue;
    const c = footprintCenter(s.tile, info.footprint, s.rotation);
    if (Math.hypot(c.x - position.x, c.y - position.y) <= STRUCTURE_INTERACT_RANGE) return s;
  }
  return null;
}

function emptyIsland(): IslandSim {
  return { islandId: '', worldSeconds: 0, clock: { day: 0, secondsIntoCycle: 0 }, weather: 'clear', bounds: { widthTiles: 0, heightTiles: 0 }, spawn: { x: 0, y: 0 }, players: {}, nodes: {}, structures: {}, enemies: {}, zones: [], healingZones: [], deathCaches: {}, nextSerial: 0 };
}
