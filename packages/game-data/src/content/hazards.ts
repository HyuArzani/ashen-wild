import type { HazardDefinition } from '../schemas';

/**
 * 05_GAME_DATA §9 hazards. Every number is an ASSUMPTION except the three from the doc:
 * poison pools 2 damage/s, cold hunger drain 1.5x outside campfire light, heat vent burst 12 damage.
 * Counters: herbal tonic (poison ward), warming stew (warmth), timing (vents).
 */
export const HAZARDS: readonly HazardDefinition[] = [
  {
    id: 'poison_pool',
    kind: 'pool',
    name: 'Poison Pool',
    description: 'Green, still water that stings. A herbal tonic wards it off for a while.',
    damagePerSecond: 2,
    counterItemId: 'herbal_tonic',
    counterStatus: 'poison_ward',
    count: { min: 5, max: 8 },
    radiusTiles: { min: 2, max: 4 },
  },
  {
    id: 'cold',
    kind: 'ambient',
    name: 'Bitter Cold',
    description: 'The whole island bites. Hunger drains faster away from firelight; a warming stew holds it off.',
    hungerDrainMultiplier: 1.5,
    counterItemId: 'warming_stew',
    counterStatus: 'warmth',
  },
  {
    id: 'heat_vent',
    kind: 'vent',
    name: 'Heat Vent',
    description: 'A crack in the ash that breathes fire on a beat. Glows first; step off before it bursts.',
    damage: 12,
    cycleSeconds: 6,
    telegraphSeconds: 1.2,
    burstSeconds: 0.5,
    count: { min: 6, max: 10 },
    radiusTiles: { min: 1, max: 2 },
  },
];
