import { CYCLE_SECONDS, type BossWorldView } from '@ashen/game-core';
import { NO_BOSS_INFO, type MapBossInfo } from '../runtime';
import { bossName } from './bossView';
import { gateProgress } from './gate';

/** "Returns in 1.4 days" from clock seconds; a guardian that is back (or about to be) reads as "stirring". */
export function respawnText(respawnsAt: number | null, nowClockSeconds: number): string | null {
  if (respawnsAt === null) return null;
  const days = (respawnsAt - nowClockSeconds) / CYCLE_SECONDS;
  if (days <= 0) return 'Stirring again';
  return `Returns in ${days >= 10 ? Math.round(days) : days.toFixed(1)} days`;
}

/** Map overlay data for the island being shown, from the world-wide boss state the server keeps current. */
export function mapBossInfo(world: BossWorldView | null, islandId: string, nowClockSeconds: number, tileUnits: number): MapBossInfo {
  if (!world) return NO_BOSS_INFO;
  const g = world.guardians.find((x) => x.islandId === islandId);
  const gate = world.gate && world.gate.islandId === islandId ? world.gate : null;
  return {
    roaming: world.roaming
      .filter((r) => r.islandId === islandId)
      .map((r) => ({ bossId: r.bossId, name: bossName(r.bossId), tile: { tx: Math.floor(r.center.x / tileUnits), ty: Math.floor(r.center.y / tileUnits) }, radiusTiles: r.radiusUnits / tileUnits })),
    guardian: g ? { bossId: g.bossId, name: bossName(g.bossId), alive: g.alive, respawnText: respawnText(g.respawnsAt, nowClockSeconds) } : null,
    gate: gate ? { open: gate.open, ...gateProgress(gate) } : null,
  };
}
