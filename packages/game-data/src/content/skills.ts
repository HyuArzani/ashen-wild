import type { SkillNodeDefinition } from '../schemas';

/** 05_GAME_DATA §11. Reveal radii are ASSUMPTIONS. */
export const SKILL_NODES: readonly SkillNodeDefinition[] = [
  { id: 'rowan_efficient_chopper', characterId: 'rowan', name: 'Efficient Chopper', description: '+5% tree harvest speed.', cost: 1, effect: { kind: 'harvest_speed', resourceTag: 'tree', multiplier: 1.05 } },
  { id: 'rowan_careful_hands', characterId: 'rowan', name: 'Careful Hands', description: '10% chance to preserve one durability point on harvest tools.', cost: 1, effect: { kind: 'durability_preserve_chance', chance: 0.1 } },
  { id: 'rowan_trail_sense', characterId: 'rowan', name: 'Trail Sense', description: 'Reveals nearby resource nodes on the map.', cost: 1, effect: { kind: 'reveal_nodes', nodeTags: ['wood', 'rock', 'plant'], radiusUnits: 320 } },
  { id: 'mira_prepared_remedies', characterId: 'mira', name: 'Prepared Remedies', description: '+5% healing item effectiveness.', cost: 1, effect: { kind: 'healing_item_effect', multiplier: 1.05 } },
  { id: 'mira_gentle_recovery', characterId: 'mira', name: 'Gentle Recovery', description: 'Herbal Ward lasts longer.', cost: 1, effect: { kind: 'active_duration', multiplier: 1.5 } },
  { id: 'mira_foragers_eye', characterId: 'mira', name: "Forager's Eye", description: 'Reveals nearby herb patches on the map.', cost: 1, effect: { kind: 'reveal_nodes', nodeTags: ['herb'], radiusUnits: 320 } },
];
