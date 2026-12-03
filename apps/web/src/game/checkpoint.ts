import type { Checkpoint, SimRejectReason, TileCoord } from '@ashen/game-core';

/**
 * Pure checkpoint presentation logic (M11, 02 §13 and §18). The server decides
 * the checkpoint; everything here only chooses which stone glows, which prompt
 * shows and what the copy says. No rules, no outcomes.
 */

export const WAYSTONE_POI_ID = 'waystone';

export const WAYSTONE_PROMPT = 'Touch the waystone';

/** Copy for the checkpoint rejections; OUT_OF_RANGE, NOT_ALIVE and INVALID_TARGET use the scene's general copy. */
export const CHECKPOINT_REJECT_TEXT: Readonly<Record<Extract<SimRejectReason, 'NOT_A_CHECKPOINT' | 'NOT_YOUR_CAMPFIRE' | 'ALREADY_ACTIVE'>, string>> = {
  NOT_A_CHECKPOINT: 'That cannot hold your checkpoint',
  NOT_YOUR_CAMPFIRE: 'That campfire belongs to someone else',
  ALREADY_ACTIVE: 'Already your checkpoint',
};

export type CheckpointSource = 'activated' | 'placed';

/** Toast for `player:checkpoint_set`. Placing a campfire always replaces the checkpoint, so it says so. */
export function checkpointToast(checkpoint: Checkpoint, source: CheckpointSource): string {
  if (checkpoint.kind === 'waystone') return 'Checkpoint set: waystone';
  if (checkpoint.kind === 'campfire') return source === 'placed' ? 'Checkpoint set: your new campfire' : 'Checkpoint set: your campfire';
  return 'Checkpoint set: the shore';
}

/** The waystone POI id that glows for this player, or null. Only the viewer's own stone glows. */
export function glowingWaystoneId(checkpoint: Checkpoint | undefined): string | null {
  return checkpoint && checkpoint.kind === 'waystone' ? checkpoint.entityId : null;
}

/** True when `entityId` (a waystone POI id or a campfire structure id) is the active checkpoint. */
export function isActiveCheckpoint(checkpoint: Checkpoint | undefined, entityId: string): boolean {
  return !!checkpoint && checkpoint.kind !== 'spawn' && checkpoint.entityId === entityId;
}

/** The interact prompt for a waystone, or null when it already holds the checkpoint. (A campfire is offered in its panel, see `campfireOffer`.) */
export function waystonePromptText(waystoneId: string, checkpoint: Checkpoint | undefined): string | null {
  return isActiveCheckpoint(checkpoint, waystoneId) ? null : WAYSTONE_PROMPT;
}

export type CampfireOfferState = 'set' | 'active' | 'far';

export interface CampfireOffer {
  entityId: string;
  /** set: the button works; active: already your checkpoint; far: stand closer. */
  state: CampfireOfferState;
}

/**
 * The checkpoint button for the campfire panel: your nearest campfire within `reachUnits` (the crafting reach),
 * and whether it can be set now (within `activationUnits`, the server's checkpoint range). Null when you own none in reach.
 */
export function campfireOffer(
  campfires: readonly { id: string; ownerPlayerId: string; center: { x: number; y: number } }[],
  self: { id: string; position: { x: number; y: number } },
  checkpoint: Checkpoint | undefined,
  reachUnits: number,
  activationUnits: number,
): CampfireOffer | null {
  let best: { id: string; dist: number } | null = null;
  for (const c of campfires) {
    if (c.ownerPlayerId !== self.id) continue;
    const dist = Math.hypot(c.center.x - self.position.x, c.center.y - self.position.y);
    if (dist <= reachUnits && (!best || dist < best.dist)) best = { id: c.id, dist };
  }
  if (!best) return null;
  if (isActiveCheckpoint(checkpoint, best.id)) return { entityId: best.id, state: 'active' };
  return { entityId: best.id, state: best.dist <= activationUnits ? 'set' : 'far' };
}

/** Where the death screen says you will wake. Names the island only when it differs from the current one. */
export function respawnDescription(checkpoint: Checkpoint | undefined, currentIslandId: string, islandName: (islandId: string) => string): string {
  const place = !checkpoint || checkpoint.kind === 'spawn' ? 'the shore' : checkpoint.kind === 'waystone' ? 'your waystone' : 'your campfire';
  if (checkpoint && checkpoint.islandId !== currentIslandId) return `${place} on ${islandName(checkpoint.islandId)}`;
  return place;
}

export type CheckpointAnchor = 'spawn' | 'waystone' | 'campfire';

export interface MapCheckpoint {
  anchor: CheckpointAnchor;
  tile: TileCoord;
}

export interface CheckpointMapView {
  /** Badge position when the checkpoint is on the island being viewed. */
  marker: MapCheckpoint | null;
  /** Island name to show in the panel when the checkpoint is on another island. */
  elsewhere: string | null;
}

export interface CheckpointMapInput {
  viewedIslandId: string;
  spawnTile: TileCoord;
  /** Waystone POIs with the tile the map draws them at. */
  waystones: readonly { id: string; tile: TileCoord }[];
  /** Campfire structures (any owner) with their tile. */
  campfires: readonly { id: string; tile: TileCoord }[];
}

/** Where the checkpoint badge goes on the viewed island, or which island holds the checkpoint instead. */
export function checkpointOnMap(checkpoint: Checkpoint | undefined, input: CheckpointMapInput, islandName: (islandId: string) => string): CheckpointMapView {
  if (!checkpoint) return { marker: null, elsewhere: null };
  if (checkpoint.islandId !== input.viewedIslandId) return { marker: null, elsewhere: islandName(checkpoint.islandId) };
  if (checkpoint.kind === 'spawn') return { marker: { anchor: 'spawn', tile: input.spawnTile }, elsewhere: null };
  const list = checkpoint.kind === 'waystone' ? input.waystones : input.campfires;
  const found = list.find((e) => e.id === checkpoint.entityId);
  return { marker: found ? { anchor: checkpoint.kind, tile: found.tile } : null, elsewhere: null };
}

/** One line for the map panel and its accessible label; empty when the map has nothing to say. */
export function checkpointMapSummary(view: CheckpointMapView): string {
  if (view.elsewhere) return `Your checkpoint is on ${view.elsewhere}.`;
  if (!view.marker) return '';
  const what = view.marker.anchor === 'waystone' ? 'a waystone' : view.marker.anchor === 'campfire' ? 'your campfire' : 'the shore';
  return `Checkpoint: ${what}.`;
}

/** Glow overlay alpha: a slow pulse between 0.75 and 1.0, steady under reduced motion. */
export function glowAlpha(timeMs: number, reduced: boolean): number {
  if (reduced) return 1;
  return 0.875 + 0.125 * Math.sin(timeMs / 600);
}
