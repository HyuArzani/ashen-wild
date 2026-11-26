import { newlyUnlockedRecipes } from '../crafting';
import type { SimContent } from './content';
import type { SimEvent, SimPlayer } from './state';

/** Grants a milestone once, with its skill points, and reports recipes it unlocked. */
export function grantMilestone(player: SimPlayer, milestoneId: string, content: SimContent): { player: SimPlayer; events: SimEvent[] } {
  if (player.milestoneIds.includes(milestoneId)) return { player, events: [] };
  const points = content.milestone(milestoneId)?.skillPoints ?? 0;
  const next: SimPlayer = { ...player, milestoneIds: [...player.milestoneIds, milestoneId], skillPoints: player.skillPoints + points };
  const events: SimEvent[] = [{ type: 'player:milestone', playerId: player.id, milestoneId, skillPoints: points }];
  for (const r of newlyUnlockedRecipes(content, player, next)) events.push({ type: 'player:recipe_unlocked', playerId: player.id, recipeId: r.id });
  return { player: next, events };
}
