/**
 * Minimal item facts the rules need. @ashen/game-data definitions satisfy
 * this structurally; game-core never imports the catalogue itself.
 */
export interface ToolInfo {
  kind: string;
  tier: number;
  power: number;
}

export interface ItemInfo {
  id: string;
  name?: string | undefined;
  category?: string | undefined;
  stackSize: number;
  durability?: number | undefined;
  tool?: ToolInfo | undefined;
  weaponDamage?: number | undefined;
  armor?: { damageReduction: number } | undefined;
  food?: { hunger: number; health: number } | undefined;
  placesStructure?: string | undefined;
  /** M13: using the item also starts this timed player status (refreshes, never stacks). */
  grantsStatus?: { status: string; durationSeconds: number } | undefined;
  bound: boolean;
}

export type ItemLookup = (itemId: string) => ItemInfo | undefined;
