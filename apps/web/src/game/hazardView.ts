import type { VentState, VentTiming } from '@ashen/game-core';

/**
 * How a heat vent looks at one instant, from the phase game-core derives
 * from the world clock (`ventPhaseAt`). The ring never relies on colour:
 * the outline is dashed while dormant, solid while warning, and the fill
 * grows to the edge as the burst nears.
 */

export interface VentVisual {
  /** Which of the two vent sprites to show. */
  sprite: 'dormant' | 'burst';
  /** Faint outline of the danger radius, always drawn so the area is learnable while dormant. */
  outline: 'dashed' | 'solid';
  outlineAlpha: number;
  /** Fill radius as a fraction of the hazard radius, 0 when nothing is warned. */
  fill: number;
  fillAlpha: number;
}

/** Quarter steps for reduced motion: the warning still advances, without a smooth sweep. */
export function stepped(fraction: number, steps = 4): number {
  const f = Math.min(1, Math.max(0, fraction));
  return Math.ceil(f * steps) / steps;
}

export function ventVisual(state: VentState, timing: VentTiming, reduced: boolean): VentVisual {
  if (state.phase === 'dormant') return { sprite: 'dormant', outline: 'dashed', outlineAlpha: 0.3, fill: 0, fillAlpha: 0 };
  if (state.phase === 'telegraph') {
    const progress = Math.min(1, state.elapsedSeconds / Math.max(0.001, timing.telegraphSeconds));
    const fill = reduced ? stepped(progress) : progress;
    return { sprite: 'dormant', outline: 'solid', outlineAlpha: 0.95, fill, fillAlpha: 0.22 + 0.3 * fill };
  }
  return { sprite: 'burst', outline: 'solid', outlineAlpha: 1, fill: 1, fillAlpha: 0.55 };
}

/** Island-wide `hazards` read with the optional-field default. */
export const placedHazards = <T>(list: readonly T[] | undefined): readonly T[] => list ?? [];

/** Display diameter of the pool decal: the pool edge is at about 172 of 192 master px, so the art is drawn 1.12× the hazard diameter. */
export const POOL_DECAL_SCALE = 1.12;
export const poolDecalSize = (radiusTiles: number, tileSize: number): number => radiusTiles * 2 * tileSize * POOL_DECAL_SCALE;
