import type { MilestoneDefinition } from '../schemas';

/** Skill point sources (02_GDD §12). Point values are ASSUMPTIONS. */
export const MILESTONES: readonly MilestoneDefinition[] = [
  { id: 'first_gather', name: 'First Gather', description: 'Harvest any resource.', skillPoints: 0 },
  { id: 'first_craft', name: 'First Craft', description: 'Craft any recipe.', skillPoints: 1 },
  { id: 'campfire_built', name: 'Hearth Lit', description: 'Place a campfire.', skillPoints: 1 },
  { id: 'workbench_built', name: 'Workshop', description: 'Place a workbench.', skillPoints: 1 },
  { id: 'first_night_survived', name: 'Night Watch', description: 'Survive a full night.', skillPoints: 1 },
  { id: 'raft_built', name: 'Shipwright', description: 'Place a raft dock.', skillPoints: 1 },
  { id: 'second_island_reached', name: 'Voyager', description: 'Land on a second island.', skillPoints: 2 },
  { id: 'first_enemy_defeated', name: 'First Blood', description: 'Defeat any enemy.', skillPoints: 1 },
];
