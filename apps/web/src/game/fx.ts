import type Phaser from 'phaser';
import { TEX } from './assets';

/**
 * Pooled particle effects with a hard cap (03 §11, 04 §9). The pure budget
 * helpers are unit-tested; `FxManager` is the only Phaser-aware part.
 */
export interface PowerHints {
  hardwareConcurrency?: number;
  /** navigator.deviceMemory in GiB where exposed. */
  deviceMemory?: number;
  saveData?: boolean;
  touch: boolean;
}

/** ASSUMPTION: ≤4 cores, ≤4 GiB or a data-saver request means a low-power device. */
export function isLowPower(h: PowerHints): boolean {
  if (h.saveData) return true;
  if (h.hardwareConcurrency !== undefined && h.hardwareConcurrency <= 4) return true;
  if (h.deviceMemory !== undefined && h.deviceMemory <= 4) return true;
  return false;
}

export interface EffectBudget {
  /** Simultaneous alive particles across all emitters. */
  maxParticles: number;
  /** Largest single burst. */
  maxBurst: number;
  /** Multiplier for ambient emission (motes, leaves, shimmer). 0 disables them. */
  ambient: number;
}

export const EFFECT_BUDGETS: Readonly<Record<'full' | 'touch' | 'low' | 'reduced', EffectBudget>> = {
  full: { maxParticles: 400, maxBurst: 24, ambient: 1 },
  touch: { maxParticles: 220, maxBurst: 14, ambient: 0.6 },
  low: { maxParticles: 120, maxBurst: 8, ambient: 0.3 },
  reduced: { maxParticles: 48, maxBurst: 6, ambient: 0 },
};

/** Reduced motion wins, then low power, then touch, else the full budget. */
export function effectBudget(h: PowerHints, reducedMotion: boolean): EffectBudget {
  if (reducedMotion) return EFFECT_BUDGETS.reduced;
  if (isLowPower(h)) return EFFECT_BUDGETS.low;
  if (h.touch) return EFFECT_BUDGETS.touch;
  return EFFECT_BUDGETS.full;
}

/** Read hints from the browser; safe to call during SSR (returns a desktop-ish default). */
export function detectPowerHints(): PowerHints {
  if (typeof navigator === 'undefined') return { touch: false };
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return {
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    saveData: nav.connection?.saveData,
    touch: nav.maxTouchPoints > 0,
  };
}

/** Depth bands shared with the scene so effects sit in the right layer. */
export const FX_DEPTH = { ground: 3, air: 49000, fog: 55000 } as const;

type EmitterName = 'chip' | 'spark' | 'dust' | 'leaf' | 'shimmer' | 'mote' | 'fog' | 'pop' | 'ember';

const PALETTE = { bone: 0xe7ddc5, gold: 0xd9b96c, mist: 0x8299a3, sage: 0x89916a, dryGrass: 0xb6a477, plum: 0x453d48 } as const;

export class FxManager {
  private readonly emitters = new Map<EmitterName, Phaser.GameObjects.Particles.ParticleEmitter>();
  private rings = 0;

  constructor(private readonly scene: Phaser.Scene, private budget: EffectBudget) {
    const add = (name: EmitterName, texture: string, depth: number, config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig): void => {
      const e = scene.add.particles(0, 0, texture, { ...config, emitting: false, maxAliveParticles: budget.maxParticles });
      e.setDepth(depth);
      this.emitters.set(name, e);
    };
    add('chip', TEX.chip, FX_DEPTH.air, { speed: { min: 40, max: 110 }, angle: { min: 200, max: 340 }, gravityY: 260, lifespan: { min: 300, max: 520 }, scale: { start: 1, end: 0.4 }, rotate: { min: 0, max: 360 }, alpha: { start: 1, end: 0.6 } });
    add('spark', TEX.dot, FX_DEPTH.air, { speed: { min: 60, max: 140 }, angle: { min: 0, max: 360 }, lifespan: { min: 160, max: 300 }, scale: { start: 0.9, end: 0 }, tint: PALETTE.bone, blendMode: 'ADD' });
    add('dust', TEX.soft, FX_DEPTH.ground, { speed: { min: 8, max: 30 }, angle: { min: 180, max: 360 }, lifespan: { min: 350, max: 600 }, scale: { start: 0.35, end: 0.8 }, alpha: { start: 0.35, end: 0 }, tint: PALETTE.dryGrass });
    add('leaf', TEX.leaf, FX_DEPTH.air, { speedX: { min: -14, max: 14 }, speedY: { min: 10, max: 22 }, gravityY: 10, lifespan: { min: 1600, max: 2600 }, rotate: { start: 0, end: 220 }, alpha: { start: 0.95, end: 0 }, scale: { min: 0.7, max: 1 }, tint: [PALETTE.sage, 0x52634a, PALETTE.dryGrass] });
    add('shimmer', TEX.leaf, FX_DEPTH.ground, { speedX: { min: 4, max: 10 }, lifespan: { min: 700, max: 1100 }, alpha: { values: [0, 0.55, 0], ease: 'Sine.easeInOut' }, scaleX: { min: 1.2, max: 2.2 }, scaleY: 0.5, tint: PALETTE.bone });
    add('mote', TEX.dot, FX_DEPTH.air, { speedX: { min: -6, max: 6 }, speedY: { min: -10, max: -3 }, lifespan: { min: 2200, max: 3600 }, scale: { start: 0.35, end: 0.2 }, alpha: { values: [0, 0.35, 0] }, tint: PALETTE.bone });
    add('fog', TEX.soft, FX_DEPTH.fog, { speedX: { min: 4, max: 12 }, speedY: { min: -2, max: 2 }, lifespan: { min: 4000, max: 7000 }, scale: { min: 2.2, max: 3.6 }, alpha: { values: [0, 0.14, 0] }, tint: PALETTE.mist });
    add('pop', TEX.dot, FX_DEPTH.air, { speed: { min: 30, max: 70 }, angle: { min: 230, max: 310 }, gravityY: 120, lifespan: { min: 320, max: 460 }, scale: { start: 0.7, end: 0 }, tint: PALETTE.gold });
    add('ember', TEX.dot, FX_DEPTH.air, { speedX: { min: -8, max: 8 }, speedY: { min: -40, max: -18 }, lifespan: { min: 500, max: 900 }, scale: { start: 0.5, end: 0 }, alpha: { start: 0.9, end: 0 }, tint: [PALETTE.gold, 0xf0c86a], blendMode: 'ADD' });
  }

  setBudget(budget: EffectBudget): void {
    this.budget = budget;
    for (const e of this.emitters.values()) e.maxAliveParticles = budget.maxParticles;
  }

  get ambient(): number {
    return this.budget.ambient;
  }

  alive(): number {
    let n = 0;
    for (const e of this.emitters.values()) n += e.getAliveParticleCount();
    return n;
  }

  /** Emit up to `count` particles, clamped by the burst and global caps. */
  private emit(name: EmitterName, x: number, y: number, count: number): void {
    const e = this.emitters.get(name);
    if (!e) return;
    const room = this.budget.maxParticles - this.alive();
    const n = Math.min(count, this.budget.maxBurst, room);
    if (n <= 0) return;
    e.emitParticleAt(x, y, n);
  }

  /** Tool impact on a node: debris in the node's colour plus a little dust (03 §11). */
  gatherImpact(x: number, y: number, tint: number): void {
    const chip = this.emitters.get('chip');
    if (chip) chip.setParticleTint(tint);
    this.emit('chip', x, y, 6);
    this.emit('dust', x, y, 2);
  }

  pickupPop(x: number, y: number): void {
    this.emit('pop', x, y, 6);
  }

  hitSpark(x: number, y: number): void {
    this.emit('spark', x, y, 7);
  }

  dustPuff(x: number, y: number, count = 4): void {
    this.emit('dust', x, y, count);
  }

  leaf(x: number, y: number): void {
    this.emit('leaf', x, y, 1);
  }

  ember(x: number, y: number): void {
    this.emit('ember', x, y, 1);
  }

  shimmer(x: number, y: number): void {
    this.emit('shimmer', x, y, 1);
  }

  mote(x: number, y: number): void {
    this.emit('mote', x, y, 1);
  }

  fog(x: number, y: number): void {
    this.emit('fog', x, y, 1);
  }

  /**
   * Expanding ground ring: the reduced-flash alternative to a hit flash and
   * the pickup/respawn accent. Capped separately because it is a game object.
   */
  ring(x: number, y: number, color: number, radius = 14, depth: number = FX_DEPTH.ground): void {
    if (this.rings >= 8) return;
    this.rings += 1;
    const c = this.scene.add.ellipse(x, y, radius * 2, radius, color, 0).setStrokeStyle(2, color, 0.9).setDepth(depth);
    this.scene.tweens.add({
      targets: c,
      scaleX: 2.2,
      scaleY: 2.2,
      alpha: 0,
      duration: 320,
      ease: 'Quad.easeOut',
      onComplete: () => {
        c.destroy();
        this.rings -= 1;
      },
    });
  }

  destroy(): void {
    for (const e of this.emitters.values()) e.destroy();
    this.emitters.clear();
  }
}
