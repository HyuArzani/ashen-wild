import type { TileCoord, Vec2 } from './ids';
import { moveItem, removeItems } from './inventory';
import type { ItemLookup } from './items';
import { tileCenter } from './movement';
import type { InventorySlot, Rotation, StructureState } from './state';
import type { SimContent, StructureInfo } from './sim/content';
import type { IslandSim, SimPlayer } from './sim/state';

/**
 * Structure placement, lookup and storage rules (02_GDD §9, 05 §8).
 * Pure functions over IslandSim; the caller commits the returned sim.
 */

export type PlacementRejectReason = 'INVALID_PLACEMENT' | 'OUT_OF_RANGE' | 'INSUFFICIENT_INGREDIENTS';

export interface Footprint {
  width: number;
  height: number;
}

const rotatedSize = (footprint: Footprint, rotation: Rotation): Footprint =>
  rotation === 90 || rotation === 270 ? { width: footprint.height, height: footprint.width } : { width: footprint.width, height: footprint.height };

/** Tiles covered by a footprint whose top-left tile is `origin`; 90/270 swap width and height. */
export function footprintTiles(origin: TileCoord, footprint: Footprint, rotation: Rotation): TileCoord[] {
  const { width, height } = rotatedSize(footprint, rotation);
  const tiles: TileCoord[] = [];
  for (let dy = 0; dy < height; dy += 1) {
    for (let dx = 0; dx < width; dx += 1) tiles.push({ tx: origin.tx + dx, ty: origin.ty + dy });
  }
  return tiles;
}

/** World-space centre of a rotated footprint. */
export function footprintCenter(origin: TileCoord, footprint: Footprint, rotation: Rotation): Vec2 {
  const { width, height } = rotatedSize(footprint, rotation);
  return tileCenter(origin.tx + (width - 1) / 2, origin.ty + (height - 1) / 2);
}

const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export type TileTest = (tx: number, ty: number) => boolean;

export interface PlacementArgs {
  player: Vec2;
  origin: TileCoord;
  structure: StructureInfo;
  rotation: Rotation;
  isBuildable: TileTest;
  occupied: TileTest;
  maxRangeUnits: number;
}

export type PlacementResult = { ok: true; tiles: TileCoord[] } | { ok: false; reason: PlacementRejectReason; tiles: TileCoord[] };

/** Collision, terrain and distance check. Tiles are always returned so the client can draw the ghost. */
export function validatePlacement(args: PlacementArgs): PlacementResult {
  const { origin, structure, rotation } = args;
  const tiles = footprintTiles(origin, structure.footprint, rotation);
  if (tiles.some((t) => !args.isBuildable(t.tx, t.ty) || args.occupied(t.tx, t.ty))) return { ok: false, reason: 'INVALID_PLACEMENT', tiles };
  if (distance(args.player, footprintCenter(origin, structure.footprint, rotation)) > args.maxRangeUnits) return { ok: false, reason: 'OUT_OF_RANGE', tiles };
  return { ok: true, tiles };
}

export interface PlaceStructureArgs {
  sim: IslandSim;
  playerId: string;
  origin: TileCoord;
  structureId: string;
  rotation: Rotation;
  content: SimContent;
  isBuildable: TileTest;
  occupied: TileTest;
  maxRangeUnits: number;
}

export type PlaceStructureResult =
  | { ok: true; sim: IslandSim; structure: StructureState; player: SimPlayer }
  | { ok: false; reason: PlacementRejectReason | 'INVALID_TARGET' };

/** Validates placement, consumes one kit item (when the structure needs one) and mints the structure. */
export function placeStructure(args: PlaceStructureArgs): PlaceStructureResult {
  const { sim, playerId, origin, structureId, rotation, content } = args;
  const info = content.structure(structureId);
  const player = sim.players[playerId];
  if (!info || !player) return { ok: false, reason: 'INVALID_TARGET' };
  const placement = validatePlacement({ player: player.position, origin, structure: info, rotation, isBuildable: args.isBuildable, occupied: args.occupied, maxRangeUnits: args.maxRangeUnits });
  if (!placement.ok) return { ok: false, reason: placement.reason };
  let inventory = player.inventory;
  if (info.kitItemId !== null) {
    const reduced = removeItems(inventory, [{ itemId: info.kitItemId, quantity: 1 }]);
    if (!reduced) return { ok: false, reason: 'INSUFFICIENT_INGREDIENTS' };
    inventory = reduced;
  }
  const id = `${sim.islandId}:structure:${sim.nextSerial}`;
  const structure: StructureState = { id, structureId, ownerPlayerId: playerId, tile: { tx: origin.tx, ty: origin.ty }, rotation };
  if (info.storageSlots !== null) structure.storage = Array.from({ length: info.storageSlots }, () => null);
  const nextPlayer: SimPlayer = { ...player, inventory };
  return {
    ok: true,
    sim: { ...sim, nextSerial: sim.nextSerial + 1, players: { ...sim.players, [playerId]: nextPlayer }, structures: { ...sim.structures, [id]: structure } },
    structure,
    player: nextPlayer,
  };
}

const tileKey = (tx: number, ty: number): string => `${tx},${ty}`;

/** Unknown structure ids fall back to a 1x1 footprint so they still block their own tile. */
const footprintOf = (s: StructureState, content: SimContent): Footprint => content.structure(s.structureId)?.footprint ?? { width: 1, height: 1 };

/** Lookup over every tile covered by an existing structure. */
export function structureOccupies(sim: IslandSim, content: SimContent): TileTest {
  const keys = new Set<string>();
  for (const s of Object.values(sim.structures)) {
    for (const t of footprintTiles(s.tile, footprintOf(s, content), s.rotation)) keys.add(tileKey(t.tx, t.ty));
  }
  return (tx, ty) => keys.has(tileKey(tx, ty));
}

function* structuresWithInfo(sim: IslandSim, content: SimContent): Generator<{ structure: StructureState; info: StructureInfo; center: Vec2 }> {
  for (const structure of Object.values(sim.structures)) {
    const info = content.structure(structure.structureId);
    if (info) yield { structure, info, center: footprintCenter(structure.tile, info.footprint, structure.rotation) };
  }
}

/** Crafting stations usable from `position`; always includes 'hand'. */
export function stationsInReach(sim: IslandSim, content: SimContent, position: Vec2, rangeUnits: number): Set<string> {
  const stations = new Set<string>(['hand']);
  for (const { info, center } of structuresWithInfo(sim, content)) {
    if (info.station !== null && distance(position, center) <= rangeUnits) stations.add(info.station);
  }
  return stations;
}

export interface NearestStructure {
  structure: StructureState;
  info: StructureInfo;
  distance: number;
}

export function nearestStructure(sim: IslandSim, content: SimContent, position: Vec2, rangeUnits: number, predicate?: (s: StructureState, info: StructureInfo) => boolean): NearestStructure | null {
  let best: NearestStructure | null = null;
  for (const { structure, info, center } of structuresWithInfo(sim, content)) {
    const d = distance(position, center);
    if (d > rangeUnits || (predicate && !predicate(structure, info))) continue;
    if (!best || d < best.distance) best = { structure, info, distance: d };
  }
  return best;
}

/** Strongest light at `position` in 0..1: full inside half the radius, linear falloff to the edge. */
export function lightAt(sim: IslandSim, content: SimContent, position: Vec2): number {
  let light = 0;
  for (const { info, center } of structuresWithInfo(sim, content)) {
    const radius = info.lightRadiusUnits;
    if (radius === null || radius <= 0) continue;
    const d = distance(position, center);
    const half = radius / 2;
    const value = d <= half ? 1 : d >= radius ? 0 : 1 - (d - half) / half;
    if (value > light) light = value;
  }
  return light;
}

export type ContainerTarget = { kind: 'inventory'; slot: number } | { kind: 'storage'; slot: number };

export interface StorageMoveArgs {
  player: SimPlayer;
  structure: StructureState;
  from: ContainerTarget;
  to: ContainerTarget;
  content: SimContent;
}

export type StorageMoveResult = { ok: true; player: SimPlayer; structure: StructureState } | { ok: false };

const validIndex = (list: readonly unknown[], i: number): boolean => Number.isInteger(i) && i >= 0 && i < list.length;

/** Moves or swaps a whole slot between a player's inventory and a structure's storage (or within either). */
export function moveBetweenPlayerAndStorage(args: StorageMoveArgs): StorageMoveResult {
  const { player, structure, from, to } = args;
  const storage = structure.storage;
  if (!storage) return { ok: false };
  const lookup: ItemLookup = (id) => args.content.item(id);
  const inv = player.inventory;
  const valid = (t: ContainerTarget): boolean => (t.kind === 'inventory' ? validIndex(inv.slots, t.slot) : validIndex(storage, t.slot));
  if (!valid(from) || !valid(to)) return { ok: false };

  if (from.kind === 'inventory' && to.kind === 'inventory') {
    const moved = moveItem(inv, from, to, null, lookup);
    return moved ? { ok: true, player: { ...player, inventory: moved }, structure } : { ok: false };
  }
  if (from.kind === 'storage' && to.kind === 'storage') {
    if (from.slot === to.slot || !storage[from.slot]) return { ok: false };
    const next = [...storage];
    next[from.slot] = storage[to.slot] ?? null;
    next[to.slot] = storage[from.slot] ?? null;
    return { ok: true, player, structure: { ...structure, storage: next } };
  }

  const invSlot = from.kind === 'inventory' ? from.slot : to.slot;
  const storeSlot = from.kind === 'storage' ? from.slot : to.slot;
  const source: InventorySlot | null = from.kind === 'inventory' ? (inv.slots[from.slot] ?? null) : (storage[from.slot] ?? null);
  if (!source) return { ok: false };
  const invItem = inv.slots[invSlot] ?? null;
  const storeItem = storage[storeSlot] ?? null;
  const slots = [...inv.slots];
  const nextStorage = [...storage];
  slots[invSlot] = storeItem;
  nextStorage[storeSlot] = invItem;
  const hotbar = slots[invSlot] === null ? inv.hotbar.map((ref) => (ref === invSlot ? null : ref)) : inv.hotbar;
  return { ok: true, player: { ...player, inventory: { ...inv, slots, hotbar } }, structure: { ...structure, storage: nextStorage } };
}
