import type { SimContent } from '@ashen/game-core';
import { CATALOGUE, CHARACTER_BY_ID, ENEMY_BY_ID, ITEM_BY_ID, MILESTONE_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, SKILL_NODE_BY_ID, STRUCTURE_BY_ID } from '@ashen/game-data';

const has = <T extends object>(table: T, id: string): id is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(table, id);

/** Adapts the static catalogue to the structural SimContent interface the rules expect. */
export const content: SimContent = {
  item: (id) => (has(ITEM_BY_ID, id) ? ITEM_BY_ID[id] : undefined),
  node: (id) => (has(RESOURCE_NODE_BY_ID, id) ? RESOURCE_NODE_BY_ID[id] : undefined),
  recipe: (id) => (has(RECIPE_BY_ID, id) ? RECIPE_BY_ID[id] : undefined),
  recipes: () => CATALOGUE.recipes,
  structure: (id) => (has(STRUCTURE_BY_ID, id) ? STRUCTURE_BY_ID[id] : undefined),
  enemy: (id) => (has(ENEMY_BY_ID, id) ? ENEMY_BY_ID[id] : undefined),
  character: (id) => (has(CHARACTER_BY_ID, id) ? CHARACTER_BY_ID[id] : undefined),
  milestone: (id) => (has(MILESTONE_BY_ID, id) ? MILESTONE_BY_ID[id] : undefined),
  skill: (id) => (has(SKILL_NODE_BY_ID, id) ? SKILL_NODE_BY_ID[id] : undefined),
};
