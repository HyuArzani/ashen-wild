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
  maxScale = 2,
): Phaser.GameObjects.RenderTexture {
  const pad = 3;
  const x0 = Math.floor(bounds.x0 - pad);
  const y0 = Math.floor(bounds.y0 - pad);
  const w = Math.max(2, Math.ceil(bounds.x1 + pad - x0));
  const h = Math.max(2, Math.ceil(bounds.y1 + pad - y0));
  // 2x for a crisp 2 px outline on high-density screens, capped so a big arena stays a sane texture
  const s = Math.min(maxScale, MAX_SIDE / w, MAX_SIDE / h);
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

/**
 * A big dashed circle as a ring of small baked tiles (M14-09): one arena-sized texture would be a full-screen blended quad
 * even though the ring itself is thin, so the ring is cut into `tiles` arcs and each gets only its own bounding box.
 */
export function bakeDashedRing(scene: Phaser.Scene, cx: number, cy: number, radius: number, colour: number, alpha: number, width: number, dashes: number, depth: number): Phaser.GameObjects.RenderTexture[] {
  const tiles = 16;
  const per = Math.max(2, Math.ceil(dashes / tiles / 2) * 2);
  const total = per * tiles;
  const step = (Math.PI * 2) / total;
  const out: Phaser.GameObjects.RenderTexture[] = [];
  for (let k = 0; k < tiles; k += 1) {
    const a0 = k * per * step;
    const a1 = (k + 1) * per * step;
    const pts = [a0, a1, (a0 + a1) / 2].map((a) => ({ x: Math.cos(a) * radius, y: Math.sin(a) * radius }));
    const bounds = {
      x0: Math.min(...pts.map((p) => p.x)) - width,
      y0: Math.min(...pts.map((p) => p.y)) - width,
      x1: Math.max(...pts.map((p) => p.x)) + width,
      y1: Math.max(...pts.map((p) => p.y)) + width,
    };
    out.push(
      bakeShape(scene, cx, cy, 0, bounds, depth, (g) => {
        g.lineStyle(width, colour, alpha);
        for (let i = k * per; i < (k + 1) * per; i += 2) {
          g.beginPath();
          g.arc(0, 0, radius, i * step, (i + 1) * step, false);
          g.strokePath();
        }
      }),
    );
  }
  return out;
}
