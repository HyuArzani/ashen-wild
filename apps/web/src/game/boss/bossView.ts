import type { BossAttackView, BossView, BossZoneView, Vec2, VentState } from '@ashen/game-core';
import { BOSS_BY_ID, ITEM_BY_ID, type BossId } from '@ashen/game-data';

/**
 * Pure presentation maths for bosses (M14, 02 §20, 03 §9a). Nothing here decides an outcome: it turns the views the server
 * sends (`BossView`, `BossAttackView`, `BossZoneView`) into what the HUD bar and the scene draw. No Phaser, unit tested.
 */

/** Telegraph accent per boss (art handoff M14); echoes use their guardian's. Fallback is ember gold. */
export const BOSS_ACCENT: Readonly<Record<string, number>> = {
  thornback_matriarch: 0xe8455a,
  verdant_stalker: 0xa66cf2,
  mire_hulk: 0x3ccfc0,
  rime_colossus: 0x3d8ee0,
  ember_wyrm: 0xffc62e,
  ashen_warden: 0xe04ecf,
  gloam_mother: 0xc8f03c,
  drowned_marauder: 0xff8a1e,
  hollow_colossus: 0x7a6cff,
};

export const FALLBACK_ACCENT = 0xd9b96c;
export const accentOf = (bossId: string): number => BOSS_ACCENT[bossId] ?? FALLBACK_ACCENT;
export const accentCss = (bossId: string): string => `#${accentOf(bossId).toString(16).padStart(6, '0')}`;

/** Echo tint: mid-dark so it still reads on pale Frostglass snow (art note). */
export const ECHO_TINT = 0x453d48;

const has = (id: string): id is BossId => Object.prototype.hasOwnProperty.call(BOSS_BY_ID, id);

export const bossName = (bossId: string): string => (has(bossId) ? BOSS_BY_ID[bossId].name : bossId);
export const bossTitle = (bossId: string): string => (has(bossId) ? BOSS_BY_ID[bossId].title : '');

/** Costume count per boss: how many phase sprites exist (the rest reuse the last). */
export const COSTUME_COUNT: Readonly<Record<string, number>> = {
  thornback_matriarch: 2,
  verdant_stalker: 2,
  mire_hulk: 2,
  rime_colossus: 3,
  ember_wyrm: 3,
  ashen_warden: 3,
};

/** Index of the costume to draw. An echo is always the tinted phase-1 shape. */
export function costumeIndex(bossId: string, phase: number, isEcho: boolean): number {
  if (isEcho) return 0;
  const n = COSTUME_COUNT[bossId] ?? 1;
  return Math.max(0, Math.min(n - 1, phase));
}

/** Display size in world units and the foot line as a fraction of the sprite height (art handoff M14). */
export interface BossSpriteSpec {
  width: number;
  height: number;
  /** Foot y in master px over canvas px, used as the sprite's y origin. */
  footFraction: number;
  /** Art faces the camera (no left/right flip). */
  camera: boolean;
}

export const BOSS_SPRITE: Readonly<Record<string, BossSpriteSpec>> = {
  thornback_matriarch: { width: 144, height: 96, footFraction: 372 / 384, camera: false },
  verdant_stalker: { width: 112, height: 144, footFraction: 564 / 576, camera: false },
  mire_hulk: { width: 160, height: 112, footFraction: 436 / 448, camera: false },
  rime_colossus: { width: 128, height: 176, footFraction: 692 / 704, camera: true },
  ember_wyrm: { width: 192, height: 112, footFraction: 436 / 448, camera: false },
  ashen_warden: { width: 144, height: 176, footFraction: 692 / 704, camera: true },
  gloam_mother: { width: 96, height: 72, footFraction: 276 / 288, camera: false },
  drowned_marauder: { width: 96, height: 128, footFraction: 500 / 512, camera: false },
  hollow_colossus: { width: 112, height: 160, footFraction: 628 / 640, camera: true },
};

/** Fallback block (no art): footprint roughly a quarter of the sprite's width. */
export const FALLBACK_SPRITE: BossSpriteSpec = { width: 96, height: 96, footFraction: 0.95, camera: false };
export const spriteSpecOf = (bossId: string): BossSpriteSpec => BOSS_SPRITE[bossId] ?? FALLBACK_SPRITE;

/** Is the boss drawn at all? Hidden (vanish, burrow) and dead bosses are not. */
export const bossDrawn = (b: Pick<BossView, 'ai'>): boolean => b.ai !== 'hidden' && b.ai !== 'dead';

/** Bosses in a fight: the ai states that mean "players are fighting it". `hidden` counts (the Stalker's vanish is part of the fight). */
const FIGHTING = new Set<BossView['ai']>(['engaged', 'telegraph', 'active', 'recovery', 'stagger', 'hidden']);
export const isFighting = (b: Pick<BossView, 'ai'>): boolean => FIGHTING.has(b.ai);

/** Inside the boss's arena circle (with a small margin so the edge does not flicker). */
export function inArena(b: Pick<BossView, 'arenaCenter' | 'arenaRadiusUnits'>, at: Vec2, margin = 16): boolean {
  return Math.hypot(at.x - b.arenaCenter.x, at.y - b.arenaCenter.y) <= b.arenaRadiusUnits + margin;
}

/* ---------------------------------------------------------------------------------------------------- boss bar */

export interface BossPip {
  state: 'done' | 'current' | 'todo';
  /** Text for assistive tech and the non-colour cue ("Phase 2 of 3, current"). */
  label: string;
}

export interface BossBarModel {
  /** Boss entity id (React key). */
  key: string;
  bossId: string;
  name: string;
  /** Under the name: the catalogue title, or "Echo" for an echo. */
  title: string;
  echo: boolean;
  /** 0..1 */
  fraction: number;
  health: number;
  maxHealth: number;
  /** 1-based phase and count, for the text "Phase 2 of 3". */
  phase: number;
  phaseCount: number;
  pips: BossPip[];
  /** Phase change in progress (stagger): the bar shows "Staggered". */
  staggered: boolean;
  /** 4+ players: the health was scaled up. */
  scaled: boolean;
  accent: string;
  /** Full sentence for the meter's aria-valuetext. */
  valueText: string;
}

export const MAX_BARS = 3;

export function bossBar(b: BossView): BossBarModel {
  const fraction = b.maxHealth > 0 ? Math.max(0, Math.min(1, b.health / b.maxHealth)) : 0;
  const name = bossName(b.bossId);
  const phase = Math.min(b.phaseCount, b.phase + 1);
  const pips: BossPip[] = Array.from({ length: b.phaseCount }, (_, i) => ({
    state: i < b.phase ? 'done' : i === b.phase ? 'current' : 'todo',
    label: `Phase ${i + 1} of ${b.phaseCount}, ${i < b.phase ? 'passed' : i === b.phase ? 'current' : 'to come'}`,
  }));
  const staggered = b.ai === 'stagger';
  const display = b.isEcho ? `Echo of ${name}` : name;
  return {
    key: b.id,
    bossId: b.bossId,
    name: display,
    title: b.isEcho ? 'Echo' : bossTitle(b.bossId),
    echo: b.isEcho,
    fraction,
    health: Math.ceil(b.health),
    maxHealth: Math.ceil(b.maxHealth),
    phase,
    phaseCount: b.phaseCount,
    pips,
    staggered,
    scaled: b.healthScaled,
    accent: accentCss(b.bossId),
    valueText: `${display}, ${Math.round(fraction * 100)} percent health, phase ${phase} of ${b.phaseCount}${staggered ? ', staggered' : ''}`,
  };
}

/** Bars to show for a player at `at`: bosses in a fight whose arena the player stands in. The Warden first, then guardians, then echoes. */
export function bossBars(bosses: readonly BossView[], at: Vec2): BossBarModel[] {
  const rank = (b: BossView): number => (b.isEcho ? 2 : b.kind === 'final' ? 0 : 1);
  return bosses
    .filter((b) => isFighting(b) && inArena(b, at))
    .sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1))
    .slice(0, MAX_BARS)
    .map(bossBar);
}

/** Cheap signature so the HUD store only changes when something visible changed (bars update at the HUD rate). */
export const barsSignature = (bars: readonly BossBarModel[]): string => bars.map((b) => `${b.key}:${b.health}:${b.phase}:${b.staggered ? 1 : 0}`).join('|');

/** Boss music state: the player stands in the arena of a boss that is in a fight. */
export const bossMusicActive = (bosses: readonly BossView[], at: Vec2): boolean => bosses.some((b) => isFighting(b) && inArena(b, at));

/* ---------------------------------------------------------------------------------------------------- telegraphs */

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 0 -> 1 across telegraphStartsAt -> activeStartsAt (the moment of impact). */
export function telegraphFill(a: Pick<BossAttackView, 'telegraphStartsAt' | 'activeStartsAt'>, now: number): number {
  return clamp01((now - a.telegraphStartsAt) / Math.max(0.001, a.activeStartsAt - a.telegraphStartsAt));
}

export type AttackStage = 'telegraph' | 'active' | 'recovery' | 'over';

export function attackStage(a: Pick<BossAttackView, 'telegraphStartsAt' | 'activeStartsAt' | 'activeEndsAt' | 'recoveryEndsAt'>, now: number): AttackStage {
  if (now < a.activeStartsAt) return 'telegraph';
  if (now < a.activeEndsAt) return 'active';
  if (now < a.recoveryEndsAt) return 'recovery';
  return 'over';
}

/**
 * Per-centre fill for a multi-centre attack with one hit per centre (the Colossus slam chain): centre i fills between the
 * previous hit (or the telegraph start) and its own hit, so the chain reads in walking order. Otherwise every centre fills
 * together, as in a single-hit telegraph (avalanche, ember rain).
 */
export function centreFills(a: Pick<BossAttackView, 'telegraphStartsAt' | 'activeStartsAt' | 'hitTimes'>, count: number, now: number): number[] {
  const sequential = count > 1 && a.hitTimes.length === count;
  if (!sequential) return Array.from({ length: count }, () => telegraphFill(a, now));
  return a.hitTimes.map((hit, i) => {
    const start = i === 0 ? a.telegraphStartsAt : (a.hitTimes[i - 1] ?? a.telegraphStartsAt);
    return clamp01((now - start) / Math.max(0.001, hit - start));
  });
}

/** True for a short window after any hit of the attack lands: the impact flash. */
export function justHit(a: Pick<BossAttackView, 'hitTimes' | 'activeStartsAt'>, now: number, windowSeconds = 0.14): boolean {
  const times = a.hitTimes.length > 0 ? a.hitTimes : [a.activeStartsAt];
  return times.some((t) => now >= t && now < t + windowSeconds);
}

/** Identity of one attack instance: the telegraph is rebuilt only when it changes, never per frame. */
export const attackSignature = (bossEntityId: string, a: BossAttackView): string => `${bossEntityId}|${a.attackId}|${a.telegraphStartsAt}`;

/** Safe-zone scanline fill: the arena disc minus the safe circles as horizontal runs [x0, x1] per row, in world units. */
export function arenaMinusCircles(center: Vec2, radius: number, safe: readonly Vec2[], safeRadius: number, step = 4): { y: number; h: number; x0: number; x1: number }[] {
  const runs: { y: number; h: number; x0: number; x1: number }[] = [];
  for (let y = center.y - radius; y < center.y + radius; y += step) {
    const mid = y + step / 2;
    const dy = mid - center.y;
    const half = Math.sqrt(Math.max(0, radius * radius - dy * dy));
    if (half <= 0) continue;
    // cut intervals of the safe circles at this row
    const cuts: [number, number][] = [];
    for (const s of safe) {
      const sdy = mid - s.y;
      const sh = Math.sqrt(Math.max(0, safeRadius * safeRadius - sdy * sdy));
      if (sh > 0) cuts.push([s.x - sh, s.x + sh]);
    }
    cuts.sort((p, q) => p[0] - q[0]);
    let x = center.x - half;
    const end = center.x + half;
    for (const [c0, c1] of cuts) {
      if (c1 <= x) continue;
      if (c0 >= end) break;
      if (c0 > x) runs.push({ y, h: step, x0: x, x1: c0 });
      x = Math.max(x, c1);
    }
    if (x < end) runs.push({ y, h: step, x0: x, x1: end });
  }
  return runs;
}

/* ---------------------------------------------------------------------------------------------------- zones */

/** Ember vent beat state at `now` (world seconds): dormant, warning, then burst; the cycle runs from `createdAt`. */
export function zoneVentState(zone: Pick<BossZoneView, 'createdAt' | 'pulse'>, now: number): VentState | null {
  const p = zone.pulse;
  if (!p) return null;
  const t = Math.max(0, now - zone.createdAt);
  const cycleIndex = Math.floor(t / p.cycleSeconds);
  const within = t - cycleIndex * p.cycleSeconds;
  const telegraphStart = p.cycleSeconds - p.telegraphSeconds - p.burstSeconds;
  const burstStart = p.cycleSeconds - p.burstSeconds;
  if (within < telegraphStart) return { phase: 'dormant', remainingSeconds: telegraphStart - within, elapsedSeconds: within, cycleIndex };
  if (within < burstStart) return { phase: 'telegraph', remainingSeconds: burstStart - within, elapsedSeconds: within - telegraphStart, cycleIndex };
  return { phase: 'burst', remainingSeconds: p.cycleSeconds - within, elapsedSeconds: within - burstStart, cycleIndex };
}

/** Tiles to place along a line zone (one sprite per tile, centred), in world units. */
export function lineTiles(origin: Vec2, direction: Vec2, lengthUnits: number, tile: number): Vec2[] {
  const n = Math.max(1, Math.round(lengthUnits / tile));
  const out: Vec2[] = [];
  for (let i = 0; i < n; i += 1) {
    const d = (i + 0.5) * (lengthUnits / n);
    out.push({ x: origin.x + direction.x * d, y: origin.y + direction.y * d });
  }
  return out;
}

/* ---------------------------------------------------------------------------------------------------- copy */

export const announceText = (bossId: string, islandName: string): string => `A ${bossName(bossId)} stirs on ${islandName}.`;
export const departText = (bossId: string, islandName: string, reason: 'dawn' | 'dusk'): string =>
  reason === 'dawn' ? `The ${bossName(bossId)} slips away with the dawn from ${islandName}.` : `The ${bossName(bossId)} withdraws from ${islandName}.`;

export interface DefeatInfo {
  bossId: string;
  isEcho: boolean;
  relicItemId: string | null;
  firstKill: boolean;
  kind: 'guardian' | 'roaming' | 'final';
}

export function defeatText(d: DefeatInfo): string {
  const name = bossName(d.bossId);
  if (d.isEcho) return `The echo of ${name} fades.`;
  if (d.kind === 'final') return `The ${name} has fallen.`;
  if (d.relicItemId && d.firstKill) {
    const relic = Object.prototype.hasOwnProperty.call(ITEM_BY_ID, d.relicItemId) ? ITEM_BY_ID[d.relicItemId as keyof typeof ITEM_BY_ID].name : d.relicItemId;
    return `${name} defeated. ${relic} claimed.`;
  }
  return `${name} defeated.`;
}

/** Where a pulled player lands: the server's position, applied at once (a snap, never a slide). */
export const pulledPosition = (p: Vec2): Vec2 => ({ x: p.x, y: p.y });

/** Heights of the bar stack (px), used to push the phone-portrait HUD down so nothing is covered. */
export const BAR_HEIGHT = { boss: 56, echo: 36, gap: 4 } as const;
export function barsHeight(bars: readonly Pick<BossBarModel, 'echo'>[]): number {
  if (bars.length === 0) return 0;
  return bars.reduce((sum, b) => sum + (b.echo ? BAR_HEIGHT.echo : BAR_HEIGHT.boss), 0) + (bars.length - 1) * BAR_HEIGHT.gap + 6;
}
