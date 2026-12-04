import Phaser from 'phaser';

export interface BakeBounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const MAX_SIDE = 2048;

/**
 * Draws a static shape once into a render texture and returns it as a single image-like object (M14-09). A Phaser Graphics
 * object re-tessellates its whole command list every frame it is visible, which is what made large telegraphs, dashed arena
 * rings and zones costly; a baked shape is one quad and animates through `alpha` alone. `draw` works in the shape's local
 * coordinates; the result is placed at (`x`, `y`) and rotated by `rotation` about the local origin.
 */
export function bakeShape(
  scene: Phaser.Scene,
  x: number,
  y: number,
  rotation: number,
  bounds: BakeBounds,
  depth: number,
  draw: (g: Phaser.GameObjects.Graphics) => void,
): Phaser.GameObjects.RenderTexture {
  const pad = 3;
  const x0 = Math.floor(bounds.x0 - pad);
  const y0 = Math.floor(bounds.y0 - pad);
  const w = Math.max(2, Math.ceil(bounds.x1 + pad - x0));
  const h = Math.max(2, Math.ceil(bounds.y1 + pad - y0));
  // 2x for a crisp 2 px outline on high-density screens, capped so a big arena stays a sane texture
  const s = Math.min(2, MAX_SIDE / w, MAX_SIDE / h);
  const g = scene.make.graphics({ x: -x0 * s, y: -y0 * s }, false).setScale(s);
  draw(g);
  const rt = scene.add.renderTexture(x, y, Math.ceil(w * s), Math.ceil(h * s));
  rt.draw(g);
  g.destroy();
  return rt
    .setOrigin(-x0 / w, -y0 / h)
    .setScale(1 / s)
    .setRotation(rotation)
    .setDepth(depth);
}

/** Dashed circle drawn in local coordinates around (0, 0). */
export function dashedCircle(g: Phaser.GameObjects.Graphics, radius: number, segments: number): void {
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i += 2) {
    g.beginPath();
    g.arc(0, 0, radius, i * step, (i + 1) * step, false);
    g.strokePath();
  }
}
