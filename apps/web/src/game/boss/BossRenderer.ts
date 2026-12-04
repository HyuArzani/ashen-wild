import Phaser from 'phaser';
import type { BossAttackView, BossView, BossZoneView, SimEvent, TelegraphGeometry, Vec2 } from '@ashen/game-core';
import { ventVisual } from '../hazardView';
import { inView } from '../sprites';
import { TEX, TEX_SCALE } from '../assets';
import { ensureTexture } from '../textures';
import { bakeDashedRing, bakeShape, dashedCircle } from './bake';
import type { FxManager } from '../fx';
import type { GameSession } from '../session';
import type { BossFrame } from './fixture';
import {
  ECHO_TINT,
  accentOf,
  arenaMinusCircles,
  attackSignature,
  attackStage,
  bossDrawn,
  bossName,
  centreFills,
  costumeIndex,
  justHit,
  lineTiles,
  spriteSpecOf,
  telegraphFill,
  zoneVentState,
} from './bossView';
import { GATE_SOCKET_POSITIONS, gateSockets, type GateSocket } from './gate';

/**
 * Phaser side of the bosses (M14): sprites with phase costumes, one telegraph per attack drawn once and faded in by alpha,
 * lingering zones (one set of objects per zone, culled per zone), the Final Gate with its sockets, and the event feedback.
 * Rules stay on the server: this draws what `BossView`, `BossAttackView` and `BossZoneView` say.
 */

const INV = 1 / TEX_SCALE;
export const BOSS_TELEGRAPH_DEPTH = 60000;
const BOSS_FOOT_Y = 14;
const CULL_MARGIN = 160;
const TILE = 32;
/** Telegraph fill is flat 40% opacity at full (03 §9a). */
const TELEGRAPH_ALPHA = 0.4;
const IMPACT_ALPHA = 0.65;
const BONE = 0xe7ddc5;
const INK = '#20232b';

export interface BossHost {
  scene: Phaser.Scene;
  fx: FxManager;
  session: GameSession;
  /** This frame's boss state (the session's, or the smoke fixture's). */
  state(): BossFrame;
  reduced(): boolean;
  /** Reduced motion or reduced flash: no impact flash, ring instead of colour pops. */
  noFlash(): boolean;
  floatText(at: Vec2, text: string, color: string): void;
}

interface BossSprite {
  id: string;
  bossId: string;
  container: Phaser.GameObjects.Container;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  arena: Phaser.GameObjects.RenderTexture[];
  costume: number;
  echo: boolean;
  labelText: string;
  hitUntil: number;
  seed: number;
}

interface TelegraphView {
  sig: string;
  accent: number;
  fills: Phaser.GameObjects.RenderTexture[];
  outlines: Phaser.GameObjects.RenderTexture[];
  labels: Phaser.GameObjects.Text[];
  attack: BossAttackView;
  centres: number;
}

interface ZoneObjects {
  id: string;
  kind: string;
  zone: BossZoneView;
  x: number;
  y: number;
  radius: number;
  sprites: Phaser.GameObjects.Image[];
  statics: Phaser.GameObjects.RenderTexture[];
  /** Redrawn (vents) when its signature changes while visible. */
  dynamic: Phaser.GameObjects.Graphics | null;
  signature: string;
  fading: boolean;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const westward = (f: BossView['facing']): boolean => f === 'w' || f === 'nw' || f === 'sw';

export class BossRenderer {
  private readonly bosses = new Map<string, BossSprite>();
  private readonly telegraphs = new Map<string, TelegraphView>();
  private readonly zones = new Map<string, ZoneObjects>();
  private gate: { sprite: Phaser.GameObjects.Image; socketObjs: Phaser.GameObjects.GameObject[]; cx: number; baseY: number; signature: string } | null = null;

  constructor(private readonly host: BossHost) {}

  private get scene(): Phaser.Scene {
    return this.host.scene;
  }

  /* ----------------------------------------------------------------------------------------------- Final Gate */

  /** The gate monolith (sealed or open) at its foot position; the scene keeps the returned sprite in its culled props. */
  addGate(cx: number, baseY: number): Phaser.GameObjects.Image {
    const sprite = this.scene.add.image(cx, baseY, TEX.finalGate).setOrigin(0.5, 500 / 512).setScale(INV).setDepth(baseY);
    this.gate = { sprite, socketObjs: [], cx, baseY, signature: '' };
    return sprite;
  }

  private updateGate(): void {
    const g = this.gate;
    if (!g) return;
    const world = this.host.state().bossWorld?.gate ?? null;
    const sockets: GateSocket[] = gateSockets(world ?? { requiredRelicIds: [], deliveredRelicIds: [] });
    const open = world?.open === true;
    const signature = `${open ? 'o' : 's'}:${sockets.map((s) => (s.state === 'delivered' ? s.relicId : s.state)).join(',')}`;
    if (signature === g.signature) return;
    g.signature = signature;
    ensureTexture(this.scene, TEX.finalGateOpen);
    g.sprite.setTexture(open ? TEX.finalGateOpen : TEX.finalGate).setOrigin(0.5, 500 / 512);
    for (const o of g.socketObjs) o.destroy();
    g.socketObjs = [];
    const left = g.cx - 48;
    const top = g.baseY - (128 * 500) / 512;
    sockets.forEach((s) => {
      const p = GATE_SOCKET_POSITIONS[s.index];
      if (!p) return;
      const x = left + p.x;
      const y = top + p.y;
      if (s.state === 'unused') {
        // a socket this world does not need: dimmed
        g.socketObjs.push(this.scene.add.circle(x, y, 3.6, 0x20232b, 0.7).setDepth(g.baseY + 0.1));
      } else if (s.state === 'delivered' && s.relicId) {
        const key = TEX.relic(s.relicId);
        ensureTexture(this.scene, key);
        if (this.scene.textures.exists(key)) g.socketObjs.push(this.scene.add.image(x, y, key).setDisplaySize(9, 9).setDepth(g.baseY + 0.2));
        g.socketObjs.push(this.scene.add.circle(x, y, 5, 0xd9b96c, 0.25).setDepth(g.baseY + 0.15));
      }
    });
  }

  /* ----------------------------------------------------------------------------------------------- frame */

  update(time: number): void {
    const now = this.host.session.island.worldSeconds;
    const view = this.scene.cameras.main.worldView;
    this.updateGate();
    this.updateBosses(time, now, view);
    this.updateTelegraphs(now);
    this.updateZones(time, now, view);
  }

  /* ----------------------------------------------------------------------------------------------- bosses */

  private textureFor(bossId: string, costume: number): string {
    const key = TEX.boss(bossId, costume);
    ensureTexture(this.scene, key);
    return this.scene.textures.exists(key) ? key : TEX.enemy('gloam_mite');
  }

  private addBoss(b: BossView): BossSprite {
    const spec = spriteSpecOf(b.bossId);
    const costume = costumeIndex(b.bossId, b.phase, b.isEcho);
    const shadow = this.scene.add.image(0, BOSS_FOOT_Y - 2, TEX.playerShadow).setAlpha(0.6).setDisplaySize(spec.width * 0.7, spec.width * 0.2);
    const sprite = this.scene.add.image(0, BOSS_FOOT_Y, this.textureFor(b.bossId, costume)).setOrigin(0.5, spec.footFraction).setScale(INV);
    const label = this.scene.add
      .text(0, BOSS_FOOT_Y - spec.height - 8, '', { fontFamily: 'system-ui, sans-serif', fontSize: '12px', color: '#e7ddc5', stroke: INK, strokeThickness: 3 })
      .setOrigin(0.5, 1);
    const container = this.scene.add.container(b.position.x, b.position.y, [shadow, sprite, label]).setDepth(b.position.y);
    let arena: Phaser.GameObjects.RenderTexture[] = [];
    if (b.kind !== 'guardian') {
      // roaming and Warden arenas have no lair marker: a dashed leash circle shows where the boss will stay (baked once)
      const r = b.arenaRadiusUnits;
      arena = bakeDashedRing(this.scene, b.arenaCenter.x, b.arenaCenter.y, r, accentOf(b.bossId), 0.35, 2, Math.max(24, Math.round(r / 4)), 0.7);
    }
    const view: BossSprite = { id: b.id, bossId: b.bossId, container, sprite, label, arena, costume, echo: b.isEcho, labelText: '', hitUntil: 0, seed: (b.position.x * 5 + b.position.y * 3) % 89 };
    this.bosses.set(b.id, view);
    return view;
  }

  private updateBosses(time: number, now: number, view: Phaser.Geom.Rectangle): void {
    const list = this.host.state().bosses;
    const live = new Set(list.map((b) => b.id));
    for (const [id, v] of this.bosses) {
      if (live.has(id)) continue;
      v.container.destroy();
      for (const t of v.arena) t.destroy();
      this.bosses.delete(id);
    }
    for (const b of list) {
      const v = this.bosses.get(b.id) ?? this.addBoss(b);
      const drawn = bossDrawn(b) && inView(view, b.position.x, b.position.y, CULL_MARGIN + b.arenaRadiusUnits * 0);
      v.container.setVisible(drawn);
      {
        const on = inView(view, b.arenaCenter.x, b.arenaCenter.y, b.arenaRadiusUnits + CULL_MARGIN);
        for (const t of v.arena) t.setVisible(on);
      }
      if (!drawn) continue;
      const stagger = b.ai === 'stagger';
      const wobble = stagger && !this.host.reduced() ? Math.sin(time / 38) * 2.5 : 0;
      v.container.setPosition(b.position.x + wobble, b.position.y).setDepth(b.position.y);
      const costume = costumeIndex(b.bossId, b.phase, b.isEcho);
      if (costume !== v.costume) {
        v.costume = costume;
        v.sprite.setTexture(this.textureFor(b.bossId, costume)).setOrigin(0.5, spriteSpecOf(b.bossId).footFraction);
      }
      const spec = spriteSpecOf(b.bossId);
      const flip = !spec.camera && westward(b.facing);
      const breathe = this.host.reduced() || stagger ? 1 : 1 + Math.sin(time / 520 + v.seed) * 0.012;
      v.sprite.setFlipX(flip).setScale(INV, INV * breathe);
      // echoes: translucent mid-dark silhouette of the guardian's first costume; returning bosses fade
      if (b.isEcho) v.sprite.setTintFill(ECHO_TINT).setAlpha(0.72);
      else if (time < v.hitUntil) v.sprite.setAlpha(1);
      else {
        v.sprite.clearTint().setAlpha(b.ai === 'returning' ? 0.5 : 1);
        if (stagger) v.sprite.setTint(0xaab0d4);
      }
      const text = `${b.isEcho ? 'Echo · ' : ''}${bossName(b.bossId)}${stagger ? ' · staggered' : ''}`;
      if (text !== v.labelText) {
        v.labelText = text;
        v.label.setText(text);
      }
    }
    void now;
  }

  /* ----------------------------------------------------------------------------------------------- telegraphs */

  private clearTelegraph(id: string): void {
    const t = this.telegraphs.get(id);
    if (!t) return;
    for (const g of t.fills) g.destroy();
    for (const g of t.outlines) g.destroy();
    for (const l of t.labels) l.destroy();
    this.telegraphs.delete(id);
  }

  private label(x: number, y: number, text: string): Phaser.GameObjects.Text {
    return this.scene.add
      .text(x, y, text, { fontFamily: 'system-ui, sans-serif', fontSize: '14px', fontStyle: 'bold', color: '#e7ddc5', stroke: INK, strokeThickness: 3 })
      .setOrigin(0.5)
      .setDepth(BOSS_TELEGRAPH_DEPTH + 2);
  }

  /** A baked shape for a telegraph; `draw` works in local coordinates (origin at `x`, `y`, rotated by `rotation`). */
  private shape(x: number, y: number, rotation: number, bounds: { x0: number; y0: number; x1: number; y1: number }, depth: number, draw: (g: Phaser.GameObjects.Graphics) => void): Phaser.GameObjects.RenderTexture {
    return bakeShape(this.scene, x, y, rotation, bounds, depth, draw);
  }

  /** Build the shapes once (flat accent fill, 2 px accent outline) and bake them; frames only change alpha. */
  private buildTelegraph(boss: BossView, attack: BossAttackView): TelegraphView {
    const accent = accentOf(boss.bossId);
    const geo: TelegraphGeometry = attack.geometry;
    const fills: Phaser.GameObjects.RenderTexture[] = [];
    const outlines: Phaser.GameObjects.RenderTexture[] = [];
    const labels: Phaser.GameObjects.Text[] = [];
    const FILL = BOSS_TELEGRAPH_DEPTH;
    const LINE = BOSS_TELEGRAPH_DEPTH + 1;
    switch (geo.shape) {
      case 'line':
      case 'pull': {
        const a = Math.atan2(geo.direction.y, geo.direction.x);
        const bounds = { x0: -4, y0: -geo.widthUnits / 2, x1: geo.lengthUnits + 4, y1: geo.widthUnits / 2 };
        fills.push(this.shape(geo.origin.x, geo.origin.y, a, bounds, FILL, (g) => void g.fillStyle(accent, 1).fillRect(0, -geo.widthUnits / 2, geo.lengthUnits, geo.widthUnits)));
        outlines.push(
          this.shape(geo.origin.x, geo.origin.y, a, bounds, LINE, (g) => {
            g.lineStyle(2, accent, 1);
            g.strokeRect(0, -geo.widthUnits / 2, geo.lengthUnits, geo.widthUnits);
            if (geo.shape !== 'pull') return;
            // chevrons point at the origin: that is where it drags you
            g.lineStyle(3, BONE, 0.9);
            for (let k = 0; k < 4; k += 1) {
              const x = geo.lengthUnits * (0.82 - k * 0.2);
              g.beginPath();
              g.moveTo(x + 9, -9);
              g.lineTo(x, 0);
              g.lineTo(x + 9, 9);
              g.strokePath();
            }
          }),
        );
        if (geo.shape === 'pull') {
          const end = { x: geo.origin.x + geo.direction.x * geo.lengthUnits, y: geo.origin.y + geo.direction.y * geo.lengthUnits };
          labels.push(this.label(end.x, end.y - 14, 'PULL'));
        }
        break;
      }
      case 'cone': {
        const a = Math.atan2(geo.direction.y, geo.direction.x);
        const half = (geo.angleDegrees * Math.PI) / 360;
        const r = geo.radiusUnits;
        const bounds = { x0: -4, y0: -r, x1: r + 4, y1: r };
        const draw = (g: Phaser.GameObjects.Graphics, fill: boolean): void => {
          g.beginPath();
          g.moveTo(0, 0);
          g.arc(0, 0, r, -half, half, false);
          g.closePath();
          if (fill) g.fillPath();
          else g.strokePath();
        };
        fills.push(this.shape(geo.origin.x, geo.origin.y, a, bounds, FILL, (g) => {
          g.fillStyle(accent, 1);
          draw(g, true);
        }));
        outlines.push(this.shape(geo.origin.x, geo.origin.y, a, bounds, LINE, (g) => {
          g.lineStyle(2, accent, 1);
          draw(g, false);
        }));
        break;
      }
      case 'ring':
      case 'zone': {
        if (geo.shape === 'zone' && geo.safe) {
          // Ash Storm: the whole arena is hit except the safe circles. Local origin = the arena centre.
          const ac = boss.arenaCenter;
          const ar = boss.arenaRadiusUnits;
          const bounds = { x0: -ar, y0: -ar, x1: ar, y1: ar };
          // ONE arena-sized translucent layer, baked at quarter-pixel density (flat colour, so nothing is lost): the arena is
          // the only large blended surface in a fight. The edge is the arena's own dashed ring, so no second arena-sized quad.
          fills.push(
            bakeShape(this.scene, ac.x, ac.y, 0, bounds, FILL, (g) => {
              g.fillStyle(accent, 1);
              for (const r of arenaMinusCircles(ac, ar, geo.centers, geo.radiusUnits, 5)) g.fillRect(r.x0 - ac.x, r.y - ac.y, r.x1 - r.x0, r.h);
            }, 0.5),
          );
          // safe spots: small pale solid rings with a word, so safety never rests on colour
          const sr = geo.radiusUnits;
          for (const c of geo.centers) {
            outlines.push(
              this.shape(c.x, c.y, 0, { x0: -sr, y0: -sr, x1: sr, y1: sr }, LINE, (g) => {
                g.fillStyle(BONE, 0.2);
                g.lineStyle(3, BONE, 1);
                g.fillCircle(0, 0, sr);
                g.strokeCircle(0, 0, sr);
              }),
            );
          }
          for (const c of geo.centers) labels.push(this.label(c.x, c.y, 'SAFE'));
          break;
        }
        const chain = geo.centers.length > 1 && attack.hitTimes.length === geo.centers.length;
        const r = geo.radiusUnits;
        const bounds = { x0: -r, y0: -r, x1: r, y1: r };
        geo.centers.forEach((c, i) => {
          fills.push(this.shape(c.x, c.y, 0, bounds, FILL, (g) => void g.fillStyle(accent, 1).fillCircle(0, 0, r)));
          outlines.push(this.shape(c.x, c.y, 0, bounds, LINE, (g) => void g.lineStyle(2, accent, 1).strokeCircle(0, 0, r)));
          if (chain) labels.push(this.label(c.x, c.y, String(i + 1)));
        });
        break;
      }
    }
    const centres = fills.length;
    return { sig: attackSignature(boss.id, attack), accent, fills, outlines, labels, attack, centres };
  }

  private updateTelegraphs(now: number): void {
    const flash = !this.host.noFlash();
    const seen = new Set<string>();
    for (const boss of this.host.state().bosses) {
      const attack = boss.attack;
      if (!attack) continue;
      const stage = attackStage(attack, now);
      if (stage === 'recovery' || stage === 'over') continue;
      seen.add(boss.id);
      let t = this.telegraphs.get(boss.id);
      if (t && t.sig !== attackSignature(boss.id, attack)) {
        this.clearTelegraph(boss.id);
        t = undefined;
      }
      if (!t) {
        t = this.buildTelegraph(boss, attack);
        this.telegraphs.set(boss.id, t);
      }
      const geo = attack.geometry;
      const sequentialCentres = geo.shape === 'ring' || (geo.shape === 'zone' && !geo.safe) ? t.fills.length : 1;
      const fills = centreFills(attack, sequentialCentres, now);
      const hit = flash && justHit(attack, now);
      t.fills.forEach((g, i) => {
        const f = stage === 'active' ? 1 : (fills[i] ?? telegraphFill(attack, now));
        g.setAlpha(hit ? IMPACT_ALPHA : TELEGRAPH_ALPHA * f);
        g.setVisible(true);
      });
      for (const o of t.outlines) o.setAlpha(stage === 'telegraph' ? 0.9 : 1);
    }
    for (const id of [...this.telegraphs.keys()]) if (!seen.has(id)) this.clearTelegraph(id);
  }

  /* ----------------------------------------------------------------------------------------------- zones */

  private buildZone(z: BossZoneView, boss: BossView | undefined): ZoneObjects {
    const accent = boss ? accentOf(boss.bossId) : 0xd9b96c;
    const sprites: Phaser.GameObjects.Image[] = [];
    const statics: Phaser.GameObjects.RenderTexture[] = [];
    let dynamic: Phaser.GameObjects.Graphics | null = null;
    let x = 0;
    let y = 0;
    let radius = 0;
    const tex = (key: string): string => {
      ensureTexture(this.scene, key);
      return key;
    };
    const geo = z.geometry;
    if (geo.shape === 'line') {
      x = geo.origin.x + (geo.direction.x * geo.lengthUnits) / 2;
      y = geo.origin.y + (geo.direction.y * geo.lengthUnits) / 2;
      radius = geo.lengthUnits / 2 + TILE;
      const tiles = lineTiles(geo.origin, geo.direction, geo.lengthUnits, TILE);
      for (const c of tiles) {
        if (z.kind === 'thorn_row') sprites.push(this.scene.add.image(c.x, c.y + TILE / 2, tex(TEX.zoneThorn)).setOrigin(0.5, 100 / 128).setScale(INV).setRotation(((c.x * 7 + c.y * 3) % 5) * 0.05).setDepth(c.y + TILE / 2));
        else if (z.kind === 'shard_wall') sprites.push(this.scene.add.image(c.x, c.y + TILE / 2 - 2, tex(TEX.zoneShard)).setOrigin(0.5, 180 / 192).setScale(INV).setDepth(c.y + TILE / 2));
        else if (z.kind === 'fire_trail') sprites.push(this.scene.add.image(c.x, c.y, tex(TEX.zoneFire)).setScale(INV).setDepth(0.65));
      }
      if (z.kind === 'shard_wall' || sprites.length === 0) {
        // solid: an outlined footprint so the wall reads as a barrier, not decoration
        const solid = sprites.length === 0;
        statics.push(
          bakeShape(this.scene, geo.origin.x, geo.origin.y, Math.atan2(geo.direction.y, geo.direction.x), { x0: -2, y0: -geo.widthUnits / 2, x1: geo.lengthUnits + 2, y1: geo.widthUnits / 2 }, 0.8, (g) => {
            g.lineStyle(2, z.kind === 'shard_wall' ? 0xcfe6f2 : accent, 0.9);
            g.strokeRect(0, -geo.widthUnits / 2, geo.lengthUnits, geo.widthUnits);
            if (solid) g.fillStyle(accent, 0.25).fillRect(0, -geo.widthUnits / 2, geo.lengthUnits, geo.widthUnits);
          }),
        );
      }
    } else {
      x = geo.center.x;
      y = geo.center.y;
      radius = geo.radiusUnits;
      if (z.kind === 'poison_pool') {
        const size = geo.radiusUnits * 2 * 1.12;
        sprites.push(this.scene.add.image(x, y, tex(TEX.zonePool)).setDisplaySize(size, size).setDepth(0.62));
        const r = geo.radiusUnits;
        statics.push(
          bakeShape(this.scene, x, y, 0, { x0: -r, y0: -r, x1: r, y1: r }, 0.7, (g) => {
            g.lineStyle(2, 0x8e9c3c, 0.85);
            dashedCircle(g, r, Math.max(16, Math.round(r / 3)));
          }),
        );
      } else if (z.kind === 'ember_vent') {
        sprites.push(this.scene.add.image(x, y, tex(TEX.zoneVent)).setOrigin(0.5, 212 / 256).setScale(INV).setDepth(y));
        dynamic = this.scene.add.graphics().setDepth(BOSS_TELEGRAPH_DEPTH - 1);
      } else {
        const r = geo.radiusUnits;
        statics.push(
          bakeShape(this.scene, x, y, 0, { x0: -r, y0: -r, x1: r, y1: r }, 0.7, (g) => {
            g.fillStyle(accent, 0.2).fillCircle(0, 0, r);
            g.lineStyle(2, accent, 0.9).strokeCircle(0, 0, r);
          }),
        );
      }
    }
    return { id: z.id, kind: z.kind, zone: z, x, y, radius, sprites, statics, dynamic, signature: '', fading: false };
  }

  private destroyZone(zo: ZoneObjects): void {
    for (const s of zo.sprites) s.destroy();
    for (const g of zo.statics) g.destroy();
    zo.dynamic?.destroy();
  }

  private updateZones(time: number, now: number, view: Phaser.Geom.Rectangle): void {
    const list = this.host.state().bossZones;
    const live = new Set(list.map((z) => z.id));
    for (const [id, zo] of this.zones) {
      if (live.has(id)) continue;
      this.destroyZone(zo);
      this.zones.delete(id);
    }
    const bosses = this.host.state().bosses;
    for (const z of list) {
      let zo = this.zones.get(z.id);
      if (!zo) {
        zo = this.buildZone(z, bosses.find((b) => b.id === z.ownerBossEntityId));
        this.zones.set(z.id, zo);
      }
      zo.zone = z;
      const on = inView(view, zo.x, zo.y, zo.radius + CULL_MARGIN);
      for (const s of zo.sprites) s.setVisible(on);
      for (const g of zo.statics) g.setVisible(on);
      zo.dynamic?.setVisible(on);
      if (!on) continue;
      // expiring zones fade over their last half second (vents last the whole fight)
      const remaining = z.until - now;
      const alpha = z.pulse || remaining > 1e4 ? 1 : clamp01(remaining / 0.5);
      for (const s of zo.sprites) s.setAlpha(alpha);
      for (const g of zo.statics) g.setAlpha(alpha);
      if (z.pulse && zo.dynamic) this.drawVent(zo, z, now, time);
    }
  }

  private drawVent(zo: ZoneObjects, z: BossZoneView, now: number, time: number): void {
    const state = zoneVentState(z, now);
    const timing = z.pulse;
    const g = zo.dynamic;
    if (!state || !timing || !g || z.geometry.shape !== 'circle') return;
    const radius = z.geometry.radiusUnits;
    const look = ventVisual(state, timing, this.host.reduced());
    // redraw only when the beat changes visibly (quarter steps of the warning fill)
    const signature = `${state.phase}:${Math.round(look.fill * 8)}`;
    const sprite = zo.sprites[0];
    if (sprite && signature !== zo.signature) {
      sprite.setTexture(look.sprite === 'burst' ? TEX.zoneVentBurst : TEX.zoneVent).setOrigin(0.5, 212 / 256);
      if (state.phase === 'burst' && zo.signature !== '' && !this.host.reduced()) for (let i = 0; i < 3; i += 1) this.host.fx.ember(zo.x + (Math.random() - 0.5) * 14, zo.y - 12 - Math.random() * 14);
    }
    if (signature === zo.signature) return;
    zo.signature = signature;
    void time;
    g.clear();
    const ring = 0xc0714f;
    if (look.outline === 'solid') {
      g.lineStyle(3, ring, look.outlineAlpha);
      g.strokeCircle(zo.x, zo.y, radius);
    } else {
      g.lineStyle(2, ring, look.outlineAlpha);
      const step = (Math.PI * 2) / 28;
      for (let i = 0; i < 28; i += 2) {
        g.beginPath();
        g.arc(zo.x, zo.y, radius, i * step, (i + 1) * step, false);
        g.strokePath();
      }
    }
    if (look.fill > 0) {
      g.fillStyle(look.sprite === 'burst' ? 0xd9b96c : ring, look.fillAlpha);
      g.fillCircle(zo.x, zo.y, Math.max(2, radius * look.fill));
    }
  }

  /* ----------------------------------------------------------------------------------------------- events */

  handleEvent(e: SimEvent, time: number): void {
    const reduced = this.host.reduced();
    switch (e.type) {
      case 'boss:spawned': {
        const b = e.boss;
        this.host.fx.dustPuff(b.position.x, b.position.y + BOSS_FOOT_Y, 6);
        if (!reduced) this.host.fx.ring(b.position.x, b.position.y + BOSS_FOOT_Y, accentOf(b.bossId), 40, BOSS_TELEGRAPH_DEPTH);
        break;
      }
      case 'boss:engaged': {
        const v = this.bosses.get(e.bossEntityId);
        if (v) this.host.fx.ring(v.container.x, v.container.y + BOSS_FOOT_Y, accentOf(e.bossId), 48, BOSS_TELEGRAPH_DEPTH);
        break;
      }
      case 'boss:damaged': {
        const v = this.bosses.get(e.bossEntityId);
        const b = this.host.state().bosses.find((x) => x.id === e.bossEntityId);
        if (!v || !b) break;
        this.host.floatText({ x: b.position.x, y: b.position.y - spriteSpecOf(b.bossId).height * 0.5 }, `-${e.amount}`, '#e7ddc5');
        this.host.fx.hitSpark(b.position.x, b.position.y - 10);
        if (!b.isEcho) {
          v.hitUntil = time + 120;
          if (this.host.noFlash()) this.host.fx.ring(b.position.x, b.position.y + BOSS_FOOT_Y, BONE, 24);
          else {
            v.sprite.setTintFill(0xffffff);
            this.scene.time.delayedCall(70, () => v.sprite.active && v.sprite.clearTint());
          }
        }
        break;
      }
      case 'boss:phase': {
        const v = this.bosses.get(e.bossEntityId);
        if (!v) break;
        // the costume swaps in the next frame (BossView.phase); the event adds the beat: a ring, a shake and a word
        const at = { x: v.container.x, y: v.container.y };
        this.host.fx.ring(at.x, at.y + BOSS_FOOT_Y, accentOf(e.bossId), 64, BOSS_TELEGRAPH_DEPTH);
        this.host.fx.dustPuff(at.x, at.y + BOSS_FOOT_Y, 8);
        this.host.floatText({ x: at.x, y: at.y - spriteSpecOf(e.bossId).height }, `Phase ${e.phase + 1}`, '#d9b96c');
        if (!reduced) this.scene.cameras.main.shake(260, 0.006);
        break;
      }
      case 'boss:defeated': {
        const v = this.bosses.get(e.bossEntityId);
        if (!v) break;
        // a detached copy keels over and fades while the sim removes the boss
        const spec = spriteSpecOf(e.bossId);
        const ghost = this.scene.add.image(v.container.x, v.container.y + BOSS_FOOT_Y, v.sprite.texture.key).setOrigin(0.5, spec.footFraction).setScale(INV).setDepth(v.container.y).setFlipX(v.sprite.flipX);
        if (e.isEcho) ghost.setTintFill(ECHO_TINT);
        this.host.fx.dustPuff(v.container.x, v.container.y + BOSS_FOOT_Y, 12);
        this.scene.tweens.add({ targets: ghost, alpha: 0, y: ghost.y + 6, duration: reduced ? 200 : 900, ease: 'Quad.easeIn', onComplete: () => ghost.destroy() });
        break;
      }
      default:
        break;
    }
  }

  /** Counts for the browser smoke's DOM hook: what is on screen right now. */
  summary(): { bosses: number; telegraphs: number; zones: number; shapes: string } {
    const shapes = [...this.telegraphs.values()].map((t) => t.attack.geometry.shape).sort().join(',');
    return { bosses: this.bosses.size, telegraphs: this.telegraphs.size, zones: this.zones.size, shapes };
  }

  destroy(): void {
    for (const id of [...this.telegraphs.keys()]) this.clearTelegraph(id);
    for (const zo of this.zones.values()) this.destroyZone(zo);
    this.zones.clear();
    for (const v of this.bosses.values()) {
      v.container.destroy();
      for (const t of v.arena) t.destroy();
    }
    this.bosses.clear();
    this.gate = null;
  }
}

