import { describe, expect, it } from 'vitest';
import { WorldHost } from '@ashen/protocol';
import { SIMULATION } from '@ashen/game-core';

/**
 * Entity stress (04 §Testing "entity/chunk stress tests"): a full party on two
 * loaded islands, stepped through a whole night so enemy spawns and AI are
 * active. The budget is deliberately generous (a 20 Hz server tick has 50 ms);
 * the printed numbers are the profile.
 */
describe('simulation stress', () => {
  it('steps a 4-player, 2-island world through a night well under the tick budget', () => {
    const host = new WorldHost({ seed: 9001, startTemplateId: 'hearth_isle' });
    const ids = ['p1', 'p2', 'p3', 'p4'];
    ids.forEach((id, i) => host.addPlayer({ id, userId: `u-${id}`, characterId: i % 2 ? 'mira' : 'rowan', displayName: id }));
    host.ctx.ensureIsland(host.world, 'island_1');
    const dt = 1 / SIMULATION.serverTickHz;
    const ticks = 20 * 60 * SIMULATION.serverTickHz; // 20 in-game minutes of real time at 20 Hz
    const dirs = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }];
    let maxEnemies = 0;
    const t0 = performance.now();
    for (let t = 0; t < ticks; t += 1) {
      ids.forEach((id, i) => host.move(id, dirs[(i + (t >> 6)) % 4] as { x: number; y: number }, dt));
      host.step(dt);
      if (t % 200 === 0) maxEnemies = Math.max(maxEnemies, Object.values(host.world.islands).reduce((n, isl) => n + Object.keys(isl.enemies).length, 0));
    }
    const perTickMs = (performance.now() - t0) / ticks;
    console.log(`sim stress: ${ticks} ticks, ${perTickMs.toFixed(3)} ms/tick, peak enemies ${maxEnemies}`);
    expect(perTickMs).toBeLessThan(5);
    expect(maxEnemies).toBeGreaterThan(0);
  });
});
