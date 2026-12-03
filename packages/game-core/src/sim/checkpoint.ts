import type { Vec2 } from '../ids';
import type { Checkpoint } from '../state';
import { footprintCenter } from '../structures';
import type { SimContent } from './content';
import type { IslandSim, SimPlayer } from './state';

/** 05 §15: a waystone activates within 48 units of where the player stands. Campfires use the same reach. */
export const CHECKPOINT_ACTIVATION_RANGE_UNITS = 48;

/** A waystone as the rules see it: the POI id and where a player stands to use it. Supplied by the host from worldgen. */
export interface WaystoneSite {
  id: string;
  position: Vec2;
}

export interface ResolvedCheckpoint {
  checkpoint: Checkpoint;
  position: Vec2;
}

/**
 * Turns a checkpoint into a standing position on its island. A missing entity
 * (unknown waystone id, campfire gone) falls back to that island's spawn and
 * returns the rewritten checkpoint (`spawn`), which the caller must store.
 */
export function resolveCheckpoint(sim: IslandSim, checkpoint: Checkpoint, waystones: readonly WaystoneSite[], content: SimContent): ResolvedCheckpoint {
  if (checkpoint.kind === 'waystone') {
    const site = waystones.find((w) => w.id === checkpoint.entityId);
    if (site) return { checkpoint, position: { ...site.position } };
  } else if (checkpoint.kind === 'campfire') {
    const structure = checkpoint.entityId === null ? undefined : sim.structures[checkpoint.entityId];
    const info = structure ? content.structure(structure.structureId) : undefined;
    if (structure && info?.functions.includes('camp_anchor')) return { checkpoint, position: footprintCenter(structure.tile, info.footprint, structure.rotation) };
  } else {
    return { checkpoint: { islandId: sim.islandId, kind: 'spawn', entityId: null }, position: { ...sim.spawn } };
  }
  return { checkpoint: { islandId: sim.islandId, kind: 'spawn', entityId: null }, position: { ...sim.spawn } };
}

/** Stores a resolved checkpoint on the player, keeping the derived respawn point in step. */
export function withCheckpoint(player: SimPlayer, resolved: ResolvedCheckpoint): SimPlayer {
  return { ...player, checkpoint: resolved.checkpoint, respawnPoint: { islandId: resolved.checkpoint.islandId, position: { ...resolved.position } } };
}
