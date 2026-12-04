import { BALANCE, WORLD_GRID } from '../constants';
import type { Vec2 } from '../ids';
import { ventBurstStartedBetween, type VentTiming } from '../hazards';
import type { SimPlayer, SimEvent } from './state';

/**
 * Hazard rules (M13, 05 §9). Pure and stateless: everything derives from the hazard sites, the player's position and the island clock.
 * Sites come from worldgen through the host (`IslandEnv.hazards`); game-core never imports the catalogue.
 *
 * - Poison pool: a living player inside the disc without a poison ward takes `damagePerSecond`, applied as one whole tick on each
 *   world-second boundary (a graze costs at most one tick). Armor does not reduce it.
 * - Heat vent: the burst damages every living player inside the disc once, when it begins (`ventBurstStartedBetween`). The telegraph
 *   (>= 0.8 s, 1.2 s in the catalogue) is the warning, a dodge's invulnerability window also avoids it.
 * - Cold: hunger drains `hungerDrainMultiplier` times faster while on a cold island, outside any campfire light, without warmth.
 * - Statuses (`poisonWardUntil`, `warmthUntil`) expire here and report it with `player:status`.
 */

export interface HazardSite {
  /** `<island>:hazard:<n>`: the key vent timing derives from. */
  id: string;
  hazardId: string;
  kind: 'pool' | 'vent';
  center: Vec2;
  radiusUnits: number;
  /** Pools. */
  damagePerSecond?: number;
  /** Vents: damage of one burst. */
  damage?: number;
  timing?: VentTiming;
}

export interface IslandHazards {
  sites: readonly HazardSite[];
  /** Hunger drain multiplier of the island's ambient cold; 1 = no cold. */
  coldHungerMultiplier: number;
}

export const NO_HAZARDS: IslandHazards = { sites: [], coldHungerMultiplier: 1 };

/** Minimum readable warning before a burst (the brief's floor); the catalogue's vent telegraph must be at least this. */
export const MIN_VENT_TELEGRAPH_SECONDS = 0.8;

export const tilesToUnits = (tiles: number): number => tiles * WORLD_GRID.tileSizeUnits;

const inside = (p: Vec2, s: HazardSite): boolean => Math.hypot(p.x - s.center.x, p.y - s.center.y) <= s.radiusUnits;

export const hasPoisonWard = (p: SimPlayer, now: number): boolean => (p.poisonWardUntil ?? 0) > now;
export const hasWarmth = (p: SimPlayer, now: number): boolean => (p.warmthUntil ?? 0) > now;

/** Hunger drain multiplier for a player this tick. `lit` is whether any campfire light reaches them. */
export function hungerMultiplierFor(hazards: IslandHazards | undefined, player: SimPlayer, lit: boolean, now: number): number {
  const m = hazards?.coldHungerMultiplier ?? 1;
  if (m <= 1 || lit || hasWarmth(player, now)) return 1;
  return m;
}

/** Direct hazard damage: respects invulnerability, ignores armor, can kill. Emits `hazard:damaged` then `player:died`. */
export function applyHazardDamage(player: SimPlayer, amount: number, site: HazardSite, now: number): { player: SimPlayer; events: SimEvent[]; died: boolean } {
  if (player.lifeState !== 'alive' || now < player.invulnerableUntil || amount <= 0) return { player, events: [], died: false };
  const health = Math.max(0, player.vitals.health - amount);
  const events: SimEvent[] = [{ type: 'hazard:damaged', playerId: player.id, hazardId: site.hazardId, hazardEntityId: site.id, amount }];
  const base: SimPlayer = { ...player, vitals: { ...player.vitals, health }, lastDamagedAt: now };
  if (health > 0) return { player: base, events, died: false };
  events.push({ type: 'player:died', playerId: player.id, cacheId: null });
  return { player: { ...base, lifeState: 'dead', respawnAt: now + BALANCE.death.respawnDelaySeconds, gather: null }, events, died: true };
}

export interface HazardStepArgs {
  player: SimPlayer;
  hazards: IslandHazards | undefined;
  /** World seconds at the end of this tick, and at its start. */
  now: number;
  prevNow: number;
  lit: boolean;
}

/** Statuses expiring, exposure flags and hazard damage for one living player and one tick. */
export function stepPlayerHazards(args: HazardStepArgs): { player: SimPlayer; events: SimEvent[]; died: boolean } {
  const { hazards, now, prevNow } = args;
  let p = args.player;
  const events: SimEvent[] = [];
  if ((p.poisonWardUntil ?? 0) > 0 && now >= (p.poisonWardUntil ?? 0)) {
    events.push({ type: 'player:status', playerId: p.id, status: 'poison_ward', active: false, untilWorldSeconds: p.poisonWardUntil ?? 0 });
    p = { ...p, poisonWardUntil: 0 };
  }
  if ((p.warmthUntil ?? 0) > 0 && now >= (p.warmthUntil ?? 0)) {
    events.push({ type: 'player:status', playerId: p.id, status: 'warmth', active: false, untilWorldSeconds: p.warmthUntil ?? 0 });
    p = { ...p, warmthUntil: 0 };
  }
  const chilled = (hazards?.coldHungerMultiplier ?? 1) > 1 && !args.lit && !hasWarmth(p, now);
  let poisoned = false;
  let died = false;
  const warded = hasPoisonWard(p, now);
  for (const site of hazards?.sites ?? []) {
    if (died) break;
    if (!inside(p.position, site)) continue;
    if (site.kind === 'pool') {
      if (warded) continue;
      poisoned = true;
      if (Math.floor(now) > Math.floor(prevNow)) {
        const r = applyHazardDamage(p, site.damagePerSecond ?? 0, site, now);
        p = r.player;
        events.push(...r.events);
        died = r.died;
      }
    } else if (site.timing && ventBurstStartedBetween(prevNow, now, site.id, site.timing)) {
      const r = applyHazardDamage(p, site.damage ?? 0, site, now);
      p = r.player;
      events.push(...r.events);
      died = r.died;
    }
  }
  if (p.chilled !== chilled || p.poisoned !== poisoned) p = { ...p, chilled, poisoned };
  return { player: p, events, died };
}
