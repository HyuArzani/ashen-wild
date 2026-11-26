import { describe, expect, it } from 'vitest';
import { PLAYER_ANIMS } from './runtime';
import { ANIM_HOLD_MS, createPose, enemyMotion, enemyPose, inView, playerPose, remoteAnim, shoreFoamRotation } from './sprites';

describe('playerPose', () => {
  it('returns finite, bounded offsets for every animation state', () => {
    const out = createPose();
    for (const anim of PLAYER_ANIMS) {
      for (const t of [0, 137, 1000, 5555]) {
        const pose = playerPose(out, anim, t, ANIM_HOLD_MS[anim] / 2, false);
        for (const v of [pose.x, pose.y, pose.sx, pose.sy, pose.rot, pose.alpha]) expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(pose.x)).toBeLessThanOrEqual(6);
        expect(Math.abs(pose.y)).toBeLessThanOrEqual(8);
        expect(pose.sx).toBeGreaterThan(0.7);
        expect(pose.sy).toBeGreaterThan(0.7);
        expect(pose.alpha).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the continuous loops still under reduced motion', () => {
    const out = createPose();
    for (const anim of ['idle', 'walk'] as const) {
      const a = playerPose(out, anim, 100, 0, true);
      expect(a.y).toBe(0);
      expect(a.rot).toBe(0);
      expect(a.sx).toBe(1);
    }
    expect(playerPose(out, 'hit', 100, ANIM_HOLD_MS.hit, true).x).toBe(0);
  });

  it('animates the walk cycle without reduced motion', () => {
    const out = createPose();
    const a = { ...playerPose(out, 'walk', 50, 0, false) };
    const b = playerPose(out, 'walk', 230, 0, false);
    expect(a.y).not.toBe(b.y);
  });

  it('attack eases from a stretched lunge back to rest as the hold expires', () => {
    const out = createPose();
    const start = { ...playerPose(out, 'attack', 0, ANIM_HOLD_MS.attack, false) };
    const end = playerPose(out, 'attack', 0, 0, false);
    expect(start.sx).toBeGreaterThan(1.1);
    expect(end.sx).toBeCloseTo(1);
    expect(end.sy).toBeCloseTo(1);
  });

  it('death lies the body down and respawn fades it in', () => {
    const out = createPose();
    expect(playerPose(out, 'death', 0, 0, false).rot).toBeCloseTo(Math.PI / 2);
    expect(playerPose(out, 'respawn', 0, ANIM_HOLD_MS.respawn, false).alpha).toBeCloseTo(0.3);
    expect(playerPose(out, 'respawn', 0, 0, false).alpha).toBeCloseTo(1);
  });
});

describe('enemyPose', () => {
  it('gives each creature a distinct movement rhythm', () => {
    const out = createPose();
    const sample = (id: string): number[] => [0, 30, 60, 90].map((t) => enemyPose(out, id, 'move', t, 1, 0, false).y);
    expect(sample('bramble_boar')).not.toEqual(sample('gloam_mite'));
    expect(sample('gloam_mite')).not.toEqual(sample('hollow_sentinel'));
  });

  it('telegraphs with posture, not colour: pose differs from idle for every enemy', () => {
    const out = createPose();
    for (const id of ['bramble_boar', 'gloam_mite', 'hollow_sentinel']) {
      const idle = { ...enemyPose(out, id, 'idle', 0, 1, 0, true) };
      const tele = { ...enemyPose(out, id, 'telegraph', 0, 1, 0, true) };
      expect(tele).not.toEqual(idle);
      const attack = enemyPose(out, id, 'attack', 0, 1, 0, true);
      expect(attack).not.toEqual(tele);
    }
  });

  it('boar leans back on the telegraph and forward on the charge, mirrored by direction', () => {
    const out = createPose();
    expect(enemyPose(out, 'bramble_boar', 'telegraph', 0, 1, 0, true).rot).toBeLessThan(0);
    expect(enemyPose(out, 'bramble_boar', 'telegraph', 0, -1, 0, true).rot).toBeGreaterThan(0);
    expect(enemyPose(out, 'bramble_boar', 'attack', 0, 1, 0, true).rot).toBeGreaterThan(0);
  });

  it('maps AI states onto body motions', () => {
    expect(enemyMotion('patrol')).toBe('move');
    expect(enemyMotion('return')).toBe('move');
    expect(enemyMotion('telegraph')).toBe('telegraph');
    expect(enemyMotion('dead')).toBe('idle');
  });
});

describe('remoteAnim', () => {
  it('prefers death, then a transient event, then gather, then movement', () => {
    expect(remoteAnim('dead', true, true, 'attack')).toBe('death');
    expect(remoteAnim('alive', true, true, 'attack')).toBe('attack');
    expect(remoteAnim('alive', true, true, null)).toBe('gather');
    expect(remoteAnim('alive', false, true, null)).toBe('walk');
    expect(remoteAnim('alive', false, false, null)).toBe('idle');
  });
});

describe('inView', () => {
  const view = { x: 100, y: 200, width: 400, height: 300 };
  it('accepts points inside the rect plus margin and rejects the rest', () => {
    expect(inView(view, 300, 350, 0)).toBe(true);
    expect(inView(view, 90, 350, 0)).toBe(false);
    expect(inView(view, 90, 350, 16)).toBe(true);
    expect(inView(view, 300, 520, 16)).toBe(false);
  });
});

describe('shoreFoamRotation', () => {
  it('turns the top-edge foam toward the land and is null away from shore', () => {
    expect(shoreFoamRotation(true, false, false, false)).toBe(0);
    expect(shoreFoamRotation(false, false, true, false)).toBeCloseTo(Math.PI);
    expect(shoreFoamRotation(false, true, false, false)).toBeCloseTo(Math.PI / 2);
    expect(shoreFoamRotation(false, false, false, true)).toBeCloseTo(-Math.PI / 2);
    expect(shoreFoamRotation(false, false, false, false)).toBeNull();
  });
});
