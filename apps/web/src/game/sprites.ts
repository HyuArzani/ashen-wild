import type { PlayerAnim } from './runtime';

/**
 * Pure, allocation-free pose math for tween-free procedural animation
 * (03 §7, §11). Poses are offsets applied on top of a sprite whose origin is
 * its foot anchor, so every state shares the same pivot. No Phaser here.
 */
export interface Pose {
  /** Offset from the foot anchor in world units. */
  x: number;
  y: number;
  /** Scale multipliers (squash/stretch) applied on top of the texture scale. */
  sx: number;
  sy: number;
  /** Lean in radians around the foot anchor. */
  rot: number;
  alpha: number;
}

export const createPose = (): Pose => ({ x: 0, y: 0, sx: 1, sy: 1, rot: 0, alpha: 1 });

export function resetPose(out: Pose): Pose {
  out.x = 0;
  out.y = 0;
  out.sx = 1;
  out.sy = 1;
  out.rot = 0;
  out.alpha = 1;
  return out;
}

/** How long transient states hold before returning to idle/walk. */
export const ANIM_HOLD_MS: Readonly<Record<PlayerAnim, number>> = {
  idle: 0,
  walk: 0,
  attack: 260,
  dodge: 320,
  gather: 600,
  ability: 500,
  hit: 200,
  death: 400,
  respawn: 800,
};

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Player pose for `anim` at wall time `time` (ms). `heldMs` is the time left
 * in a transient state; progress runs 0 → 1 as it expires. With reduced
 * motion the continuous loops go still but the discrete state poses remain,
 * so the state machine stays readable.
 */
export function playerPose(out: Pose, anim: PlayerAnim, time: number, heldMs: number, reduced: boolean): Pose {
  resetPose(out);
  const hold = ANIM_HOLD_MS[anim];
  const p = hold > 0 ? clamp01(1 - heldMs / hold) : 1;
  switch (anim) {
    case 'idle':
      if (!reduced) {
        const b = Math.sin(time / 420);
        out.y = b * 1.2;
        out.sy = 1 + b * 0.012;
        out.sx = 1 - b * 0.008;
      }
      break;
    case 'walk':
      if (!reduced) {
        const s = Math.sin(time / 110);
        out.y = -Math.abs(s) * 3;
        out.rot = s * 0.06;
      }
      break;
    case 'gather':
      out.y = 3;
      out.sy = 0.94;
      if (!reduced) out.rot = Math.sin(time / 150) * 0.14;
      break;
    case 'attack':
      out.sx = 1.16 - 0.16 * p;
      out.sy = 0.88 + 0.12 * p;
      out.y = -2 * (1 - p);
      break;
    case 'dodge':
      out.sx = 0.82;
      out.sy = 1.14;
      out.alpha = 0.6;
      out.y = -4 * Math.sin(p * Math.PI);
      break;
    case 'ability': {
      const k = Math.sin(p * Math.PI);
      out.sx = 1 + 0.1 * k;
      out.sy = 1 + 0.1 * k;
      out.y = -3 * k;
      break;
    }
    case 'hit':
      out.sy = 0.95;
      out.sx = 1.04;
      if (!reduced) out.x = Math.sin(p * Math.PI * 4) * 2 * (1 - p);
      else out.rot = -0.08 * (1 - p);
      break;
    case 'death':
      out.rot = (Math.PI / 2) * clamp01(p * 1.5);
      out.alpha = 0.7;
      break;
    case 'respawn':
      out.alpha = 0.3 + 0.7 * p;
      out.y = -6 * (1 - p);
      out.sy = 0.8 + 0.2 * p;
      break;
    default:
      break;
  }
  return out;
}

export type EnemyMotion = 'idle' | 'move' | 'telegraph' | 'attack' | 'recovery';

/** Collapse the AI state machine into what the body is doing. */
export function enemyMotion(ai: string): EnemyMotion {
  switch (ai) {
    case 'patrol':
    case 'detect':
    case 'return':
      return 'move';
    case 'telegraph':
    case 'attack':
    case 'recovery':
      return ai;
    default:
      return 'idle';
  }
}

/**
 * Distinct movement rhythm per creature (03 §9): the boar coils and charges,
 * the mite skitters, the sentinel sways slowly and rises before a slam.
 * `dirX` is the sign of the attack direction so leans read as forward/back
 * regardless of sprite flip. `seed` desynchronises loops between individuals.
 */
export function enemyPose(out: Pose, enemyId: string, motion: EnemyMotion, time: number, dirX: number, seed: number, reduced: boolean): Pose {
  resetPose(out);
  const t = time + seed * 97;
  const d = dirX < 0 ? -1 : 1;
  switch (enemyId) {
    case 'bramble_boar':
      if (motion === 'move' && !reduced) {
        const s = Math.sin(t / 90);
        out.y = -Math.abs(s) * 2;
        out.rot = s * 0.04;
      } else if (motion === 'telegraph') {
        out.rot = -0.18 * d;
        out.x = -4 * d;
        out.sx = 0.92;
        out.sy = 1.04;
        if (!reduced) out.y = Math.abs(Math.sin(t / 40)) * 1.5;
      } else if (motion === 'attack') {
        out.rot = 0.16 * d;
        out.sx = 1.18;
        out.sy = 0.9;
        out.x = 3 * d;
      } else if (motion === 'recovery') {
        out.sy = 0.9;
        out.y = 2;
      } else if (!reduced) {
        out.sy = 1 + Math.sin(t / 600) * 0.02;
      }
      break;
    case 'gloam_mite':
      if (motion === 'move' && !reduced) {
        out.y = -Math.abs(Math.sin(t / 45)) * 1.5;
        out.x = Math.sin(t / 90) * 1;
      } else if (motion === 'telegraph') {
        out.sy = 0.78;
        out.sx = 1.1;
        out.y = 3;
        if (!reduced) out.x = Math.sin(t / 30) * 0.8;
      } else if (motion === 'attack') {
        out.sx = 1.2;
        out.sy = 0.85;
        out.rot = 0.1 * d;
      } else if (motion === 'recovery') {
        out.sy = 0.9;
      } else if (!reduced) {
        out.x = Math.sin(t / 70) > 0.92 ? 1 : 0;
      }
      break;
    case 'hollow_sentinel':
      if (motion === 'telegraph') {
        out.y = -6;
        out.sy = 1.08;
        out.sx = 0.96;
      } else if (motion === 'attack') {
        out.y = 4;
        out.sx = 1.15;
        out.sy = 0.85;
      } else if (motion === 'recovery') {
        out.y = 2;
        out.sy = 0.96;
      } else if (!reduced) {
        out.rot = Math.sin(t / 900) * 0.04;
        out.y = Math.sin(t / 700) * 1;
      }
      break;
    default:
      if (motion === 'telegraph') out.sy = 0.9;
      else if (motion === 'attack') out.sx = 1.1;
      break;
  }
  return out;
}

/** Derive a remote player's anim from sim state and the last transient event. */
export function remoteAnim(lifeState: string, gathering: boolean, moving: boolean, transient: PlayerAnim | null): PlayerAnim {
  if (lifeState !== 'alive') return 'death';
  if (transient && transient !== 'death') return transient;
  if (gathering) return 'gather';
  return moving ? 'walk' : 'idle';
}

export interface ViewRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Cheap visibility test used for culling static sprites (04 §9). */
export function inView(view: ViewRect, x: number, y: number, margin: number): boolean {
  return x >= view.x - margin && x <= view.x + view.width + margin && y >= view.y - margin && y <= view.y + view.height + margin;
}

/**
 * Rotation for a shoreline foam tile whose art runs along its top edge, given
 * which neighbours are land. Null when the water tile touches no land.
 */
export function shoreFoamRotation(n: boolean, e: boolean, s: boolean, w: boolean): number | null {
  if (n) return 0;
  if (s) return Math.PI;
  if (e) return Math.PI / 2;
  if (w) return -Math.PI / 2;
  return null;
}
