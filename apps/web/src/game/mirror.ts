import { tileCenter, type DeathCacheSim, type IslandSim, type ResourceNodeState, type SimEnemy, type SimPlayer, type StructureState, type Vec2 } from '@ashen/game-core';
import type { DeltaSnapshot, IslandSnapshot, WorldEvent } from '@ashen/protocol';

/**
 * Pure helpers that keep the client's IslandSim mirror in step with the
 * authoritative server (04 §4). The mirror is plain data the scene renders;
 * nothing here decides outcomes, it only reproduces what the server said.
 */

/** Build a fresh mirror from a full island snapshot. The client never mints entities, so `nextSerial` stays 0. */
export function mirrorFromSnapshot(snapshot: IslandSnapshot): IslandSim {
  const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> => {
    const out: Record<string, T> = {};
    for (const item of list) out[item.id] = item;
    return out;
  };
  return {
    islandId: snapshot.island.islandId,
    worldSeconds: snapshot.worldSeconds,
    clock: snapshot.clock,
    weather: snapshot.weather,
    bounds: { widthTiles: snapshot.island.widthTiles, heightTiles: snapshot.island.heightTiles },
    spawn: tileCenter(snapshot.island.spawnTile.tx, snapshot.island.spawnTile.ty),
    players: byId(snapshot.players),
    nodes: byId(snapshot.resourceNodes),
    structures: byId(snapshot.structures),
    enemies: byId(snapshot.enemies),
    zones: [],
    healingZones: snapshot.healingZones,
    deathCaches: byId(snapshot.deathCaches),
    nextSerial: 0,
  };
}

function withPlayer(island: IslandSim, player: SimPlayer): IslandSim {
  return { ...island, players: { ...island.players, [player.id]: player } };
}

function withoutKey<T>(record: Record<string, T>, id: string): Record<string, T> {
  if (!(id in record)) return record;
  const next = { ...record };
  delete next[id];
  return next;
}

/**
 * Apply one reliable world event so the mirror stays exact between deltas.
 * Events the scene only renders (damage numbers, telegraphs, toasts) leave
 * the mirror untouched; the next delta carries their state.
 */
export function applyEventToMirror(island: IslandSim, event: WorldEvent, selfId: string): IslandSim {
  switch (event.type) {
    case 'node:harvested':
    case 'node:regrown':
      return { ...island, nodes: { ...island.nodes, [event.node.id]: event.node } };
    case 'structure:placed':
      return { ...island, structures: { ...island.structures, [event.structure.id]: event.structure } };
    case 'structure:storage': {
      const s = island.structures[event.structureEntityId];
      if (!s) return island;
      return { ...island, structures: { ...island.structures, [s.id]: { ...s, storage: event.storage } } };
    }
    case 'enemy:spawned':
      return { ...island, enemies: { ...island.enemies, [event.enemy.id]: event.enemy } };
    case 'enemy:died': {
      const e = island.enemies[event.enemyEntityId];
      if (!e) return island;
      return { ...island, enemies: { ...island.enemies, [e.id]: { ...e, ai: 'dead', health: 0, attack: null, targetPlayerId: null } } };
    }
    case 'cache:created':
      return { ...island, deathCaches: { ...island.deathCaches, [event.cache.id]: event.cache } };
    case 'cache:recovered':
    case 'cache:expired':
      return { ...island, deathCaches: withoutKey(island.deathCaches, event.cacheId) };
    case 'player:died': {
      const p = island.players[event.playerId];
      if (!p) return island;
      return withPlayer(island, { ...p, lifeState: 'dead', gather: null });
    }
    case 'player:respawned': {
      const p = island.players[event.playerId];
      if (!p) return island;
      return withPlayer(island, { ...p, lifeState: 'alive', position: { ...event.position }, respawnAt: null });
    }
    case 'island:transition': {
      let players = island.players;
      for (const id of event.playerIds) if (id !== selfId) players = withoutKey(players, id);
      return players === island.players ? island : { ...island, players };
    }
    case 'player:joined':
      if (event.player.islandId !== island.islandId) return island;
      return withPlayer(island, event.player);
    case 'player:left':
      return event.playerId === selfId ? island : { ...island, players: withoutKey(island.players, event.playerId) };
    default:
      return island;
  }
}

/**
 * Apply a 10 Hz delta. `self` replaces every field of the local player
 * except position/facing (those are predicted; see `reconcilePosition`).
 * Remote players and enemies take the authoritative fields verbatim.
 */
export function applyDeltaToMirror(island: IslandSim, delta: DeltaSnapshot, selfId: string): IslandSim {
  const players: Record<string, SimPlayer> = { ...island.players };
  const current = players[selfId];
  const self: SimPlayer = current ? { ...delta.self, position: current.position, facing: current.facing } : delta.self;
  players[selfId] = self;
  for (const p of delta.players) {
    if (p.id === selfId) continue;
    const existing = players[p.id];
    if (!existing) continue;
    players[p.id] = { ...existing, position: p.position, facing: p.facing, vitals: p.vitals, lifeState: p.lifeState, gather: p.gather };
  }
  const enemies: Record<string, SimEnemy> = { ...island.enemies };
  for (const e of delta.enemies) {
    const existing = enemies[e.id];
    if (!existing) continue;
    enemies[e.id] = { ...existing, position: e.position, facing: e.facing, health: e.health, ai: e.ai, attack: e.attack, attackDir: e.attackDir, stateUntil: e.stateUntil };
  }
  let nodes: Record<string, ResourceNodeState> = island.nodes;
  let structures: Record<string, StructureState> = island.structures;
  let deathCaches: Record<string, DeathCacheSim> = island.deathCaches;
  let removedEnemies = enemies;
  let removedPlayers = players;
  for (const id of delta.removedEntityIds) {
    removedEnemies = withoutKey(removedEnemies, id);
    nodes = withoutKey(nodes, id);
    structures = withoutKey(structures, id);
    deathCaches = withoutKey(deathCaches, id);
    if (id !== selfId) removedPlayers = withoutKey(removedPlayers, id);
  }
  return { ...island, worldSeconds: delta.worldSeconds, clock: delta.clock, players: removedPlayers, enemies: removedEnemies, nodes, structures, deathCaches };
}

/** Soft correction of the predicted local position toward the authoritative one. */
export const SNAP_SELF_UNITS = 48;
export const SELF_CORRECTION_FRACTION = 0.25;

export function reconcilePosition(predicted: Vec2, authoritative: Vec2, snapUnits = SNAP_SELF_UNITS, fraction = SELF_CORRECTION_FRACTION): Vec2 {
  const dx = authoritative.x - predicted.x;
  const dy = authoritative.y - predicted.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return predicted;
  if (dist > snapUnits) return { x: authoritative.x, y: authoritative.y };
  return { x: predicted.x + dx * fraction, y: predicted.y + dy * fraction };
}

/** Timed position samples for a remote entity; render time lags the newest sample so motion stays smooth. */
export interface PositionSample {
  /** Seconds (any monotonic clock shared by all samples). */
  t: number;
  position: Vec2;
}

export interface EntityTrack {
  prev: PositionSample;
  next: PositionSample;
}

export const INTERPOLATION_DELAY_SECONDS = 0.1;
export const SNAP_REMOTE_UNITS = 200;

export function pushSample(track: EntityTrack | undefined, sample: PositionSample): EntityTrack {
  if (!track) return { prev: sample, next: sample };
  return { prev: track.next, next: sample };
}

/**
 * Position at `renderTime`, linearly between the last two samples; clamped
 * to the newest sample when the render time has caught up (no extrapolation).
 * A jump longer than `snapUnits` (respawn, teleport) snaps to the newest sample.
 */
export function interpolate(track: EntityTrack, renderTime: number, snapUnits = SNAP_REMOTE_UNITS): Vec2 {
  const { prev, next } = track;
  const jump = Math.hypot(next.position.x - prev.position.x, next.position.y - prev.position.y);
  if (jump > snapUnits) return { ...next.position };
  const span = next.t - prev.t;
  if (span <= 0) return { ...next.position };
  const a = Math.min(1, Math.max(0, (renderTime - prev.t) / span));
  return { x: prev.position.x + (next.position.x - prev.position.x) * a, y: prev.position.y + (next.position.y - prev.position.y) * a };
}
