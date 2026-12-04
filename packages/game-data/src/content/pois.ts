import type { PoiTemplate } from '../schemas';

/** 05_GAME_DATA §10 and 02_GDD §13. Loot amounts, spacing and footprints are ASSUMPTIONS. */
export const POI_TEMPLATES: readonly PoiTemplate[] = [
  {
    id: 'abandoned_camp',
    name: 'Abandoned Camp',
    description: 'A collapsed tent, a cold fire ring and a small cache someone never came back for.',
    reward: {
      kind: 'loot',
      items: [
        { itemId: 'rope', quantity: 2 },
        { itemId: 'berry', quantity: 4 },
        { itemId: 'flint', quantity: 2 },
      ],
    },
    guardEnemyId: null,
    minSpacingTiles: 24,
    footprintTiles: { width: 6, height: 6 },
    mvp: true,
  },
  {
    id: 'overgrown_shrine',
    name: 'Overgrown Shrine',
    description: 'An ancient marker ringed by a wild herb garden.',
    reward: { kind: 'recipe_clue', recipeId: 'herbal_tonic' },
    guardEnemyId: null,
    minSpacingTiles: 24,
    footprintTiles: { width: 6, height: 6 },
    mvp: true,
  },
  {
    id: 'broken_watchtower',
    name: 'Broken Watchtower',
    description: 'A leaning tower. Climbing it reveals the surrounding map.',
    reward: { kind: 'map_reveal', radiusCells: 6 },
    guardEnemyId: null,
    minSpacingTiles: 32,
    footprintTiles: { width: 4, height: 4 },
    mvp: true,
  },
  {
    id: 'shipwreck',
    name: 'Shipwreck',
    description: 'Broken hull on the shore. Salvage here unlocks raft building.',
    reward: {
      kind: 'loot',
      items: [
        { itemId: 'rope', quantity: 3 },
        { itemId: 'wood_log', quantity: 4 },
      ],
    },
    guardEnemyId: null,
    minSpacingTiles: 24,
    footprintTiles: { width: 8, height: 5 },
    mvp: true,
  },
  {
    id: 'ancient_root',
    name: 'Ancient Root',
    description: 'A humming root guarded by a Hollow Sentinel.',
    reward: { kind: 'loot', items: [{ itemId: 'ancient_shard', quantity: 1 }] },
    guardEnemyId: 'hollow_sentinel',
    minSpacingTiles: 32,
    footprintTiles: { width: 6, height: 6 },
    mvp: false,
  },
  {
    id: 'waystone',
    name: 'Waystone',
    description: 'A standing stone on a cleared circle. Lay a hand on it and the isle will remember where you stood.',
    reward: { kind: 'checkpoint', activationRangeUnits: 48 },
    guardEnemyId: null,
    // ASSUMPTION: 2+ per island, one near the dock (05 §8); spacing is a placeholder until placement lands.
    minSpacingTiles: 40,
    footprintTiles: { width: 2, height: 2 },
    mvp: false,
  },
  // M13: arenas stay empty until M14 (guardians) and the gate is inert until M14 (relic delivery).
  {
    id: 'boss_lair',
    name: 'Boss Lair',
    description: 'A ringed arena with a single way in. Something old waits at its heart.',
    reward: { kind: 'boss_arena', arenaRadiusTiles: 14 },
    guardEnemyId: null,
    minSpacingTiles: 40,
    footprintTiles: { width: 5, height: 5 },
    // ASSUMPTION: "far from the dock" (02 §19) is 40 tiles; the 14-tile arena around the footprint is kept clear by the generator
    minDockDistanceTiles: 40,
    mvp: true,
  },
  {
    id: 'final_gate',
    name: 'Final Gate',
    description: 'A sealed monolith of ash-black stone, cold to the touch. It waits for something.',
    reward: { kind: 'final_gate' },
    guardEnemyId: null,
    minSpacingTiles: 40,
    footprintTiles: { width: 7, height: 5 },
    minDockDistanceTiles: 30, // ASSUMPTION
    mvp: true,
  },
];
