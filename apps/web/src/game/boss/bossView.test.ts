import { describe, expect, it } from 'vitest';
import type { BossAttackView, BossView } from '@ashen/game-core';
import { announceText, arenaMinusCircles, attackStage, bossBar, bossBars, bossMusicActive, centreFills, costumeIndex, defeatText, departText, inArena, justHit, lineTiles, telegraphFill, zoneVentState } from './bossView';

const boss = (over: Partial<BossView> = {}): BossView => ({
  id: 'b1',
  bossId: 'thornback_matriarch',
  kind: 'guardian',
  position: { x: 100, y: 100 },
  facing: 'e',
  health: 260,
  maxHealth: 520,
  phase: 0,
  phaseCount: 2,
  ai: 'engaged',
  stateUntil: 0,
  isEcho: false,
  arenaCenter: { x: 100, y: 100 },
  arenaRadiusUnits: 448,
  attack: null,
  targetPlayerId: null,
  healthScaled: false,
  ...over,
});

const attack = (over: Partial<BossAttackView> = {}): BossAttackView => ({
  attackId: 'matriarch_charge',
  geometry: { shape: 'ring', centers: [{ x: 0, y: 0 }], radiusUnits: 96 },
  telegraphStartsAt: 10,
  activeStartsAt: 11,
  activeEndsAt: 11.6,
  recoveryEndsAt: 13,
  hitTimes: [11],
  ...over,
});

describe('boss bar', () => {
  it('shows name, title, fraction and phase pips', () => {
    const m = bossBar(boss({ phase: 1 }));
    expect(m.name).toBe('Thornback Matriarch');
    expect(m.title).toContain('Hearth');
    expect(m.fraction).toBeCloseTo(0.5);
    expect(m.pips.map((p) => p.state)).toEqual(['done', 'current']);
    expect(m.phase).toBe(2);
    expect(m.valueText).toContain('phase 2 of 2');
  });

  it('labels echoes and flags stagger without colour', () => {
    const m = bossBar(boss({ isEcho: true, ai: 'stagger' }));
    expect(m.name).toBe('Echo of Thornback Matriarch');
    expect(m.title).toBe('Echo');
    expect(m.staggered).toBe(true);
    expect(m.valueText).toContain('staggered');
  });

  it('lists only fighting bosses whose arena holds the player, Warden first, echoes last', () => {
    const near = { x: 120, y: 100 };
    const list = [
      boss({ id: 'e', isEcho: true, kind: 'final' }),
      boss({ id: 'g', kind: 'guardian' }),
      boss({ id: 'w', kind: 'final', bossId: 'ashen_warden', phaseCount: 3 }),
      boss({ id: 'idle', ai: 'idle' }),
      boss({ id: 'dead', ai: 'dead' }),
      boss({ id: 'far', arenaCenter: { x: 5000, y: 5000 } }),
    ];
    expect(bossBars(list, near).map((b) => b.key)).toEqual(['w', 'g', 'e']);
  });
});

describe('boss music and arena', () => {
  it('is on only while a fighting boss holds the player in its arena', () => {
    const p = { x: 100, y: 100 };
    expect(bossMusicActive([boss()], p)).toBe(true);
    expect(bossMusicActive([boss({ ai: 'idle' })], p)).toBe(false);
    expect(bossMusicActive([boss({ ai: 'returning' })], p)).toBe(false);
    expect(bossMusicActive([boss({ ai: 'hidden' })], p)).toBe(true);
    expect(bossMusicActive([boss()], { x: 2000, y: 100 })).toBe(false);
    expect(inArena(boss(), { x: 100 + 448 + 10, y: 100 })).toBe(true);
  });
});

describe('telegraph timing', () => {
  it('fills 0 to 1 across the telegraph', () => {
    const a = attack();
    expect(telegraphFill(a, 10)).toBe(0);
    expect(telegraphFill(a, 10.5)).toBeCloseTo(0.5);
    expect(telegraphFill(a, 12)).toBe(1);
    expect(attackStage(a, 10.2)).toBe('telegraph');
    expect(attackStage(a, 11.2)).toBe('active');
    expect(attackStage(a, 12)).toBe('recovery');
    expect(attackStage(a, 14)).toBe('over');
  });

  it('fills a slam chain in walking order', () => {
    const a = attack({ hitTimes: [11, 11.4, 11.8], activeStartsAt: 11 });
    const mid = centreFills(a, 3, 10.5);
    expect(mid[0]).toBeCloseTo(0.5);
    expect(mid[1]).toBe(0);
    expect(mid[2]).toBe(0);
    const late = centreFills(a, 3, 11.6);
    expect(late.slice(0, 2)).toEqual([1, 1]);
    expect(late[2]).toBeCloseTo(0.5);
  });

  it('fills all centres together when hits do not match the centres', () => {
    const a = attack({ hitTimes: [11] });
    expect(centreFills(a, 3, 10.5)).toEqual([0.5, 0.5, 0.5]);
  });

  it('flashes briefly after each hit', () => {
    const a = attack({ hitTimes: [11, 11.5] });
    expect(justHit(a, 11.05)).toBe(true);
    expect(justHit(a, 11.3)).toBe(false);
    expect(justHit(a, 11.55)).toBe(true);
  });
});

describe('safe zones', () => {
  it('cuts the safe circles out of the arena rows', () => {
    const runs = arenaMinusCircles({ x: 0, y: 0 }, 100, [{ x: 0, y: 0 }], 30, 4);
    // the row through the centre is split into a left and a right run around the safe circle
    const row = runs.filter((r) => r.y <= 0 && r.y + r.h > 0);
    expect(row).toHaveLength(2);
    expect(row[0]?.x1).toBeCloseTo(-30, 0);
    expect(row[1]?.x0).toBeCloseTo(30, 0);
    // no run overlaps the safe circle's middle
    expect(runs.some((r) => r.x0 < 0 && r.x1 > 0 && Math.abs(r.y) < 20)).toBe(false);
  });

  it('keeps full rows outside every safe circle', () => {
    const runs = arenaMinusCircles({ x: 0, y: 0 }, 100, [{ x: 0, y: 0 }], 10, 4);
    const top = runs.find((r) => r.y < -90);
    expect(top).toBeDefined();
  });
});

describe('zones and copy', () => {
  it('derives the vent beat from createdAt', () => {
    const z = { createdAt: 100, pulse: { cycleSeconds: 6, telegraphSeconds: 1.5, burstSeconds: 0.5 } };
    expect(zoneVentState(z, 101)?.phase).toBe('dormant');
    expect(zoneVentState(z, 100 + 4.5)?.phase).toBe('telegraph');
    expect(zoneVentState(z, 100 + 5.6)?.phase).toBe('burst');
    expect(zoneVentState(z, 100 + 6.2)?.phase).toBe('dormant');
    expect(zoneVentState({ createdAt: 0, pulse: null }, 5)).toBeNull();
  });

  it('places one tile per 32 units along a line', () => {
    const t = lineTiles({ x: 0, y: 0 }, { x: 1, y: 0 }, 128, 32);
    expect(t).toHaveLength(4);
    expect(t[0]?.x).toBe(16);
    expect(t[3]?.x).toBe(112);
  });

  it('picks costumes by phase, echoes always the first', () => {
    expect(costumeIndex('rime_colossus', 2, false)).toBe(2);
    expect(costumeIndex('thornback_matriarch', 2, false)).toBe(1);
    expect(costumeIndex('thornback_matriarch', 1, true)).toBe(0);
    expect(costumeIndex('gloam_mother', 0, false)).toBe(0);
  });

  it('words the announcements', () => {
    expect(announceText('gloam_mother', 'Greenveil Isle')).toBe('A Gloam Mother stirs on Greenveil Isle.');
    expect(departText('gloam_mother', 'Greenveil Isle', 'dawn')).toContain('dawn');
    expect(defeatText({ bossId: 'thornback_matriarch', isEcho: false, relicItemId: 'relic_thorn', firstKill: true, kind: 'guardian' })).toContain('Thorn Relic');
    expect(defeatText({ bossId: 'thornback_matriarch', isEcho: false, relicItemId: null, firstKill: false, kind: 'guardian' })).toBe('Thornback Matriarch defeated.');
    expect(defeatText({ bossId: 'thornback_matriarch', isEcho: true, relicItemId: null, firstKill: false, kind: 'final' })).toContain('echo');
  });
});

describe('bar stack height', () => {
  it('is zero without bars and grows by bar kind', async () => {
    const { barsHeight, BAR_HEIGHT } = await import('./bossView');
    expect(barsHeight([])).toBe(0);
    expect(barsHeight([{ echo: false }])).toBe(BAR_HEIGHT.boss + 6);
    expect(barsHeight([{ echo: false }, { echo: true }])).toBe(BAR_HEIGHT.boss + BAR_HEIGHT.echo + BAR_HEIGHT.gap + 6);
  });
});
