import { findBestTool, type Inventory, type ItemLookup } from '@ashen/game-core';

/**
 * Wording for a node the player cannot harvest yet because of the tool.
 * Tier-2 nodes (bog iron, ice crystal, ember ore, obsidian) need a
 * reinforced pickaxe, so a stone pickaxe in hand gets "a better pickaxe"
 * rather than the misleading "missing tool".
 */
export function missingToolText(required: { kind: string; tier: number } | null, inventory: Inventory, lookup: ItemLookup): string {
  if (!required) return 'Missing tool';
  const best = findBestTool(inventory, required.kind, lookup);
  if (best && best.tier < required.tier) return `Needs a better ${required.kind} (tier ${required.tier})`;
  return required.tier > 1 ? `Needs a tier ${required.tier} ${required.kind}` : `Needs a ${required.kind}`;
}
