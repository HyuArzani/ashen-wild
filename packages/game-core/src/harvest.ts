import { BALANCE } from './constants';
import { addItems, findBestTool, wearTool } from './inventory';
import type { ItemLookup } from './items';
import { tileCenter } from './movement';
import type { Vec2 } from './ids';
import type { Inventory, ItemStack, ResourceNodeState } from './state';

/** Structural subset of a resource node definition (satisfied by @ashen/game-data). */
export interface HarvestNodeInfo {
  id: string;
  yields: readonly { itemId: string; min: number; max: number }[];
  requiredTool: { kind: string; tier: number } | null;
  bonusTool: { kind: string; yieldMultiplier: number } | null;
  harvests: number;
  harvestSeconds: number;
  respawn: { kind: 'never' } | { kind: 'timer'; seconds: number };
  tags: readonly string[];
}

export type HarvestRejectReason = 'OUT_OF_RANGE' | 'MISSING_TOOL' | 'NODE_DEPLETED' | 'INVENTORY_FULL';

export interface HarvestCheck {
  ok: boolean;
  reason: HarvestRejectReason | null;
  /** Tool that will be used and worn, if any. */
  toolSlot: number | null;
  /** Human-readable requirement when a tool is missing, e.g. "pickaxe". */
  requires: string | null;
}

/** ASSUMPTION: durability lost per harvest action. */
export const TOOL_WEAR_PER_HARVEST = 1;

/** Validates range, depletion and tool without touching state. */
export function checkHarvest(player: Vec2, node: ResourceNodeState, info: HarvestNodeInfo, inv: Inventory, lookup: ItemLookup, range = BALANCE.interaction.rangeUnits): HarvestCheck {
  const c = tileCenter(node.tile.tx, node.tile.ty);
  const dist = Math.hypot(c.x - player.x, c.y - player.y);
  const none: HarvestCheck = { ok: false, reason: null, toolSlot: null, requires: info.requiredTool?.kind ?? null };
  if (dist > range) return { ...none, reason: 'OUT_OF_RANGE' };
  if (node.harvestsRemaining <= 0) return { ...none, reason: 'NODE_DEPLETED' };
  let toolSlot: number | null = null;
  if (info.requiredTool) {
    const tool = findBestTool(inv, info.requiredTool.kind, lookup);
    if (!tool || tool.tier < info.requiredTool.tier) return { ...none, reason: 'MISSING_TOOL' };
    toolSlot = tool.slot;
  } else if (info.bonusTool) {
    toolSlot = findBestTool(inv, info.bonusTool.kind, lookup)?.slot ?? null;
  }
  return { ok: true, reason: null, toolSlot, requires: info.requiredTool?.kind ?? null };
}

export interface HarvestOptions {
  /** Flat bonus added to the total yield of the first listed item (character ability). */
  bonusYield?: number;
  /** Chance to skip tool wear (skill). */
  preserveToolChance?: number;
  nowWorldSeconds: number;
  /** Uniform [0,1) source so results are reproducible and server-controlled. */
  random: () => number;
}

export type HarvestResult =
  | { ok: true; inventory: Inventory; node: ResourceNodeState; granted: ItemStack[]; toolBroke: boolean; toolItemId: string | null }
  | { ok: false; reason: HarvestRejectReason };

/**
 * Resolves one harvest action atomically. Yields are rolled, then checked
 * against inventory capacity; if anything would not fit, nothing changes
 * (06 scenario 5). Node depletion and tool wear apply only on success.
 */
export function resolveHarvest(player: Vec2, node: ResourceNodeState, info: HarvestNodeInfo, inv: Inventory, lookup: ItemLookup, opts: HarvestOptions): HarvestResult {
  const check = checkHarvest(player, node, info, inv, lookup);
  if (!check.ok || check.reason) return { ok: false, reason: check.reason ?? 'OUT_OF_RANGE' };

  const usingBonus = info.bonusTool !== null && check.toolSlot !== null && lookup(inv.slots[check.toolSlot]?.itemId ?? '')?.tool?.kind === info.bonusTool.kind;
  const granted: ItemStack[] = [];
  info.yields.forEach((y, i) => {
    let qty = y.min + Math.floor(opts.random() * (y.max - y.min + 1));
    if (usingBonus && info.bonusTool) qty = Math.max(1, Math.floor(qty * info.bonusTool.yieldMultiplier));
    if (i === 0) qty += opts.bonusYield ?? 0;
    if (qty > 0) granted.push({ itemId: y.itemId, quantity: qty });
  });

  const add = addItems(inv, granted, lookup);
  if (add.rejected.length > 0) return { ok: false, reason: 'INVENTORY_FULL' };

  let inventory = add.inventory;
  let toolBroke = false;
  let toolItemId: string | null = null;
  if (check.toolSlot !== null) {
    toolItemId = inventory.slots[check.toolSlot]?.itemId ?? null;
    const preserve = (opts.preserveToolChance ?? 0) > 0 && opts.random() < (opts.preserveToolChance ?? 0);
    if (!preserve) {
      const worn = wearTool(inventory, check.toolSlot, TOOL_WEAR_PER_HARVEST);
      inventory = worn.inventory;
      toolBroke = worn.broke;
    }
  }

  const remaining = node.harvestsRemaining - 1;
  const regrowAt = remaining > 0 ? node.regrowAtWorldSeconds : info.respawn.kind === 'timer' ? opts.nowWorldSeconds + info.respawn.seconds : null;
  return { ok: true, inventory, node: { ...node, harvestsRemaining: remaining, regrowAtWorldSeconds: regrowAt }, granted, toolBroke, toolItemId };
}

/** Restores a depleted node whose regrow time has passed. */
export function regrowNode(node: ResourceNodeState, info: HarvestNodeInfo, nowWorldSeconds: number): ResourceNodeState {
  if (node.harvestsRemaining > 0 || node.regrowAtWorldSeconds === null || nowWorldSeconds < node.regrowAtWorldSeconds) return node;
  return { ...node, harvestsRemaining: info.harvests, regrowAtWorldSeconds: null };
}
