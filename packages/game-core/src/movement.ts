import { BALANCE, WORLD_GRID } from './constants';
import type { Vec2 } from './ids';
import type { Facing } from './state';

/**
 * Movement rules shared by client prediction and the authoritative server.
 * Pure functions; no engine types.
 */

/** Clamp an input vector to unit length so diagonals are never faster (06 §5 scenario 3). */
export function normalizeMove(x: number, y: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len === 0 || !Number.isFinite(len)) return { x: 0, y: 0 };
  if (len <= 1) return { x, y };
  return { x: x / len, y: y / len };
}

const FACINGS: readonly Facing[] = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];

/** Eight-way facing from a movement vector; `fallback` when not moving. Screen space: +y is down. */
export function facingFromVector(v: Vec2, fallback: Facing): Facing {
  if (v.x === 0 && v.y === 0) return fallback;
  const angle = Math.atan2(v.y, v.x);
  const octant = Math.round(angle / (Math.PI / 4)) & 7;
  return FACINGS[octant] ?? fallback;
}

export interface Bounds {
  widthTiles: number;
  heightTiles: number;
}

export type IsBlocked = (tx: number, ty: number) => boolean;

/** Player collision radius in world units. ASSUMPTION: half a tile minus padding. */
export const PLAYER_RADIUS_UNITS = WORLD_GRID.tileSizeUnits * 0.35;

export const worldToTile = (v: number): number => Math.floor(v / WORLD_GRID.tileSizeUnits);

function circleBlocked(x: number, y: number, isBlocked: IsBlocked): boolean {
  const r = PLAYER_RADIUS_UNITS;
  // sample the four extremes of the circle
  return isBlocked(worldToTile(x - r), worldToTile(y)) || isBlocked(worldToTile(x + r), worldToTile(y)) || isBlocked(worldToTile(x), worldToTile(y - r)) || isBlocked(worldToTile(x), worldToTile(y + r));
}

/**
 * Advances a position by one step with axis-separated collision so players
 * slide along walls. Speed is clamped to the balance constant.
 */
export function stepPosition(pos: Vec2, move: Vec2, dtSeconds: number, bounds: Bounds, isBlocked: IsBlocked, speedUnitsPerSecond: number = BALANCE.movement.speedUnitsPerSecond): Vec2 {
  const unit = normalizeMove(move.x, move.y);
  const speed = Math.min(speedUnitsPerSecond, BALANCE.movement.speedUnitsPerSecond);
  const dx = unit.x * speed * dtSeconds;
  const dy = unit.y * speed * dtSeconds;
  const maxX = bounds.widthTiles * WORLD_GRID.tileSizeUnits - PLAYER_RADIUS_UNITS;
  const maxY = bounds.heightTiles * WORLD_GRID.tileSizeUnits - PLAYER_RADIUS_UNITS;
  const clampX = (x: number): number => Math.min(maxX, Math.max(PLAYER_RADIUS_UNITS, x));
  const clampY = (y: number): number => Math.min(maxY, Math.max(PLAYER_RADIUS_UNITS, y));

  let x = clampX(pos.x + dx);
  if (circleBlocked(x, pos.y, isBlocked)) x = pos.x;
  let y = clampY(pos.y + dy);
  if (circleBlocked(x, y, isBlocked)) y = pos.y;
  return { x, y };
}

export const tileCenter = (tx: number, ty: number): Vec2 => ({
  x: (tx + 0.5) * WORLD_GRID.tileSizeUnits,
  y: (ty + 0.5) * WORLD_GRID.tileSizeUnits,
});
