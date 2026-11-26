import type { TileCoord } from '../ids';
import { tileCenter } from '../movement';
import type { StructureState } from '../state';
import { footprintCenter, footprintTiles, validatePlacement } from '../structures';
import { applyCommand, STRUCTURE_INTERACT_RANGE, type ApplyResult, type SimCommand, type SimCommandEnvelope, type SimContext } from './commands';
import type { SimContent } from './content';
import type { IslandSim, SimEvent, SimPlayer } from './state';
import { stepSim } from './step';
import { grantMilestone } from './milestones';

/**
 * A world is a set of islands sharing one clock. Players live on exactly
 * one island at a time; travel (02 §Travel, 04 §Island transitions) moves
 * the whole party and their raft from one dock to another.
 */

export interface WorldSim {
  islands: Record<string, IslandSim>;
  /** Islands the party may sail to, in discovery order. Generation is the host's job. */
  knownIslandIds: readonly string[];
}

/** Static per-island facts the rules need; built by the host from worldgen output. */
export interface IslandEnv {
  isBlocked: (tx: number, ty: number) => boolean;
  isBuildable: (tx: number, ty: number) => boolean;
  isDock: (tx: number, ty: number) => boolean;
  dockTiles: readonly TileCoord[];
  spawnTile: TileCoord;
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

export interface WorldCommandEnvelope {
  commandId: string;
  playerId: string;
  command: WorldCommand;
}

export interface WorldApplyResult extends ApplyResult {
  world: WorldSim;
  islandId: string | null;
}

export function islandContext(ctx: WorldContext, islandId: string): SimContext | null {
  const env = ctx.env(islandId);
  if (!env) return null;
  return { content: ctx.content, random: ctx.random, ledger: ctx.ledger, isBlocked: env.isBlocked, isBuildable: env.isBuildable, isDock: env.isDock };
}

export function findPlayerIsland(world: WorldSim, playerId: string): string | null {
  for (const [id, island] of Object.entries(world.islands)) if (playerId in island.players) return id;
  return null;
}

export function applyWorldCommand(world: WorldSim, env: WorldCommandEnvelope, ctx: WorldContext): WorldApplyResult {
  const islandId = findPlayerIsland(world, env.playerId);
  const rejected = (reason: ApplyResult['reason'] & string): WorldApplyResult => ({
    world,
    islandId,
    sim: islandId ? (world.islands[islandId] as IslandSim) : emptyIsland(),
    events: [{ type: 'command:rejected', playerId: env.playerId, commandId: env.commandId, reason }],
    accepted: false,
    reason,
  });
  if (!islandId) return rejected('INVALID_TARGET');
  const sim = world.islands[islandId];
  const simCtx = islandContext(ctx, islandId);
  if (!sim || !simCtx) return rejected('INVALID_TARGET');
  if (env.command.type === 'island:travel') return travel(world, islandId, env, env.command, ctx, simCtx);
  const r = applyCommand(sim, { commandId: env.commandId, playerId: env.playerId, command: env.command } satisfies SimCommandEnvelope, simCtx);
  return { ...r, world: { ...world, islands: { ...world.islands, [islandId]: r.sim } }, islandId };
}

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
    // respawn follows the party unless a camp was built elsewhere (ASSUMPTION)
    const keepsCamp = p.respawnPoint.islandId !== fromId || (p.respawnPoint.position.x !== sim.spawn.x || p.respawnPoint.position.y !== sim.spawn.y);
    let moved: SimPlayer = { ...p, islandId: dest.islandId, position: { ...landing }, gather: null, respawnPoint: keepsCamp ? p.respawnPoint : { islandId: dest.islandId, position: { ...landing } } };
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
  return { world: { ...world, islands }, events };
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
