import type { BossView, BossWorldView, BossZoneView, Vec2 } from '@ashen/game-core';
import type { GameSession } from '../session';

/** The boss state the scene draws this frame: the session's, or a test fixture's. */
export interface BossFrame {
  bosses: readonly BossView[];
  bossZones: readonly BossZoneView[];
  bossWorld: BossWorldView | null;
}

/**
 * Browser-smoke hook: `window.__ashenBossFixture = (worldSeconds, player) => BossFrame` replaces the server's boss state so the
 * smoke can put every boss, telegraph shape and zone on screen without a real fight. Times in the returned views are relative
 * to the `worldSeconds` it is called with, so a telegraph can be held at any point of its fill. Nothing sets it in the product.
 */
export type BossFixtureFn = (worldSeconds: number, player: Vec2) => BossFrame;

export function bossFrame(session: GameSession, player: Vec2): BossFrame {
  const fixture = (globalThis as { __ashenBossFixture?: BossFixtureFn }).__ashenBossFixture;
  if (typeof fixture === 'function') return fixture(session.island.worldSeconds, player);
  return { bosses: session.bosses, bossZones: session.bossZones, bossWorld: session.bossWorld };
}

export const EMPTY_BOSS_FRAME: BossFrame = { bosses: [], bossZones: [], bossWorld: null };
