import type { CharacterDefinition } from '../schemas';

/** 02_GDD §5 and 05_GAME_DATA §6. Numeric ability tuning marked ASSUMPTION. */
export const CHARACTERS: readonly CharacterDefinition[] = [
  {
    id: 'rowan',
    name: 'Rowan',
    title: 'Trail Forager',
    description: 'A practical forager in layered earth tones. Gathers wood faster than anyone.',
    passive: {
      name: 'Woodwise',
      description: 'Gathers common wood 15% faster.',
      effect: { kind: 'harvest_speed', resourceTag: 'wood', multiplier: 1.15 },
    },
    active: {
      name: 'Quick Harvest',
      description: 'Briefly speeds up gathering and adds bonus yield to the next successful harvest.',
      cooldownSeconds: 45,
      staminaCost: 0,
      effect: { kind: 'quick_harvest', durationSeconds: 10, speedMultiplier: 1.5, bonusYield: 1 }, // ASSUMPTION
    },
    meleeDamageMultiplier: 1,
    startingKit: [
      { itemId: 'field_knife', quantity: 1 },
      { itemId: 'berry', quantity: 4 },
    ],
    skillNodeIds: ['rowan_efficient_chopper', 'rowan_careful_hands', 'rowan_trail_sense'],
  },
  {
    id: 'mira',
    name: 'Mira',
    title: 'Field Medic',
    description: 'A herbalist in pale sage and muted gold. Keeps the party standing.',
    passive: {
      name: 'Steady Hands',
      description: 'Crafted basic healing items restore 15% more health.',
      effect: { kind: 'healing_item_effect', multiplier: 1.15 },
    },
    active: {
      name: 'Herbal Ward',
      description: 'Creates a short-lived healing field for nearby allies.',
      cooldownSeconds: 60,
      staminaCost: 0,
      effect: { kind: 'healing_zone', durationSeconds: 6, radiusUnits: 96, healthPerSecond: 4 }, // ASSUMPTION
    },
    meleeDamageMultiplier: 0.95,
    startingKit: [
      { itemId: 'herb', quantity: 3 },
      { itemId: 'berry', quantity: 4 },
    ],
    skillNodeIds: ['mira_prepared_remedies', 'mira_gentle_recovery', 'mira_foragers_eye'],
  },
];
