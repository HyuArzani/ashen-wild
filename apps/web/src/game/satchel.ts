import { isPackable, packBlockReason, SATCHEL_SLOTS, emptySatchelSlots, type InventorySlot, type PackBlockReason, type SatchelSlots } from '@ashen/game-core';
import type { CommandRejectReason, PackSource, SatchelUpdate } from '@ashen/protocol';
import { ITEM_BY_ID, type ItemDefinition } from '@ashen/game-data';

/**
 * Pure satchel presentation logic (M12, 02 §18). The server decides every
 * transfer; this module only tracks which transfers are still waiting for
 * their confirmation, which items to grey out and what the copy says.
 * No rules: packability comes from `packBlockReason` in game-core.
 */

const itemDefinition = (itemId: string): ItemDefinition | null => (itemId in ITEM_BY_ID ? ITEM_BY_ID[itemId as keyof typeof ITEM_BY_ID] : null);

// ---- packability --------------------------------------------------------------

export const PACK_BLOCK_TEXT: Readonly<Record<PackBlockReason, string>> = {
  bound: 'Bound to this world',
  kit: 'Structure kits stay behind',
  relic: 'Relics stay with their world',
  warden_heart: "The Warden's Heart stays with its world",
  unknown_item: 'Unknown item',
};

export interface PackBlock {
  reason: PackBlockReason;
  text: string;
}

/** Why `slot` cannot go in the satchel, or null when it can. */
export function packBlock(slot: Pick<InventorySlot, 'itemId'> | null): PackBlock | null {
  if (!slot) return null;
  const reason = packBlockReason(itemDefinition(slot.itemId) ?? undefined);
  return reason === null ? null : { reason, text: PACK_BLOCK_TEXT[reason] };
}

export const slotIsPackable = (slot: Pick<InventorySlot, 'itemId'>): boolean => isPackable(itemDefinition(slot.itemId) ?? undefined);

export const itemNameOf = (slot: Pick<InventorySlot, 'itemId'>): string => itemDefinition(slot.itemId)?.name ?? slot.itemId;

// ---- transfer state -----------------------------------------------------------

export interface PendingTransfer {
  commandId: string;
  direction: 'pack' | 'unpack';
  satchelSlot: number;
  /** What the player sees moving; display only, the server reads its own stack. */
  stack: InventorySlot;
  /** True once `server:satchel` carried this key; the applied ack finishes it. */
  seen: boolean;
}

export interface SatchelError {
  text: string;
  /** Set when the same commandId may be sent again (SATCHEL_UNAVAILABLE). */
  retryCommandId: string | null;
}

export interface SatchelState {
  /** False in solo (LocalSession) and before the welcome: the UI hides. */
  available: boolean;
  slots: SatchelSlots;
  pending: PendingTransfer[];
  error: SatchelError | null;
}

export const NO_SATCHEL: SatchelState = { available: false, slots: emptySatchelSlots(), pending: [], error: null };

export const initialSatchel = (slots: SatchelSlots): SatchelState => ({ available: true, slots, pending: [], error: null });

/** Replaces the satchel after a join or reconnect; transfers still waiting for their ack stay pending. */
export const withSlots = (state: SatchelState, slots: SatchelSlots): SatchelState => ({ ...state, available: true, slots });

export type SlotView = 'empty' | 'filled' | 'pending';

export function slotView(state: SatchelState, index: number): SlotView {
  if (state.pending.some((p) => p.satchelSlot === index)) return 'pending';
  return state.slots[index] ? 'filled' : 'empty';
}

/** The stack to draw in a slot: the pending transfer's stack while it waits, else the confirmed one. */
export function slotStack(state: SatchelState, index: number): InventorySlot | null {
  const pending = state.pending.find((p) => p.satchelSlot === index);
  if (pending) return pending.direction === 'pack' ? pending.stack : (state.slots[index] ?? pending.stack);
  return state.slots[index] ?? null;
}

/** Lowest slot that is empty and not already targeted by a pending pack; null when there is none. */
export function lowestFreeSlot(state: SatchelState): number | null {
  for (let i = 0; i < SATCHEL_SLOTS; i += 1) if (slotView(state, i) === 'empty') return i;
  return null;
}

export const freeSlotCount = (state: SatchelState): number => Array.from({ length: SATCHEL_SLOTS }, (_, i) => i).filter((i) => slotView(state, i) === 'empty').length;

export const satchelIsEmpty = (slots: SatchelSlots): boolean => slots.every((s) => s === null);

export interface PackPlan {
  /** What goes on the wire: null (the server takes the lowest free slot) unless the player named a slot. */
  payloadSlot: number | null;
  /** Where the pending stack is drawn until the server says where it went. */
  displaySlot: number;
}

/**
 * M12-07: a pack names a satchel slot only when the player picked one; otherwise the server chooses, so a retry (same commandId,
 * identical payload) lands in whatever slot is free by then. A different payload would be a new action with a new commandId.
 */
export function planPack(state: SatchelState, explicitSlot: number | null): PackPlan | null {
  if (explicitSlot !== null) return { payloadSlot: explicitSlot, displaySlot: explicitSlot };
  const free = lowestFreeSlot(state);
  return free === null ? null : { payloadSlot: null, displaySlot: free };
}

/** A transfer was sent: it waits on its slot and clears the previous error. */
export function beginTransfer(state: SatchelState, transfer: Omit<PendingTransfer, 'seen'>): SatchelState {
  return { ...state, error: null, pending: [...state.pending.filter((p) => p.commandId !== transfer.commandId), { ...transfer, seen: false }] };
}

/** `server:satchel`: new slots, and the matching pending transfer is marked as seen (an ack finishes it). */
export function applySatchelUpdate(state: SatchelState, update: SatchelUpdate): SatchelState {
  const key = update.transfer?.key;
  return { ...state, available: true, slots: update.satchel.slots, pending: key ? state.pending.map((p) => (p.commandId === key ? { ...p, seen: true, satchelSlot: update.transfer?.satchelSlot ?? p.satchelSlot } : p)) : state.pending };
}

/** `server:ack applied`: the transfer is done and shown as such. */
export const settleApplied = (state: SatchelState, commandId: string): SatchelState => (state.pending.some((p) => p.commandId === commandId) ? { ...state, pending: state.pending.filter((p) => p.commandId !== commandId) } : state);

/** `server:ack rejected`: the transfer never happened; say why, inline. */
export function settleRejected(state: SatchelState, commandId: string, reason: string): SatchelState {
  const known = state.pending.find((p) => p.commandId === commandId);
  if (!known) return state;
  return {
    ...state,
    pending: state.pending.filter((p) => p.commandId !== commandId),
    error: { text: satchelRejectText(reason, known.direction), retryCommandId: SAME_ID_RETRY.has(reason) ? commandId : null },
  };
}

export const dismissError = (state: SatchelState): SatchelState => (state.error ? { ...state, error: null } : state);

/** Rejections that are safe to retry with the same commandId (the transfer has not been decided). TRANSFER_ABORTED needs a new one. */
export const SAME_ID_RETRY: ReadonlySet<string> = new Set(['SATCHEL_UNAVAILABLE', 'BUSY']);

/** Leave world is allowed only when no pack or unpack is waiting for its confirmation. */
export const canLeave = (state: SatchelState): boolean => state.pending.length === 0;

/** The command to send for a retry of a failed transfer reusing its id (SATCHEL_UNAVAILABLE only). */
export function retryable(state: SatchelState): string | null {
  return state.error?.retryCommandId ?? null;
}

// ---- copy ---------------------------------------------------------------------

const REJECT_TEXT: Partial<Record<CommandRejectReason, string>> = {
  NOT_PACKABLE: 'That item cannot go in the satchel',
  UNKNOWN_STACK: 'That item is no longer there',
  SATCHEL_FULL: 'The satchel is full',
  SATCHEL_SLOT_EMPTY: 'That satchel slot is empty',
  NOT_AT_CHECKPOINT: 'Unpack at a waystone, your campfire or the starting shore',
  TRANSFER_KEY_REUSED: 'That did not go through. Try again',
  TRANSFER_ABORTED: 'That did not go through. Nothing moved, try again',
  SATCHEL_UNAVAILABLE: 'The satchel is busy right now. Try again in a moment',
  INVENTORY_FULL: 'Not enough room in your bag. Make space and try again',
  NOT_ALIVE: 'You cannot unpack while down',
  BUSY: 'Another world is moving your satchel. Try again in a moment',
  RATE_LIMITED: 'Too fast. Try again in a moment',
  DUPLICATE_COMMAND: 'Already done',
};

export function satchelRejectText(reason: string, direction: 'pack' | 'unpack'): string {
  if (reason === 'NOT_ALIVE' && direction === 'pack') return 'That did not go through. Try again';
  return REJECT_TEXT[reason as CommandRejectReason] ?? 'The satchel could not do that. Try again';
}

export const SATCHEL_FAR_TEXT = 'Unpack at a waystone, your campfire or the starting shore';

export const PACK_STAY_NOTE = 'Packed items stay in your satchel even if you stay.';

/** One accessible name per slot, shared by every satchel view. */
export function satchelSlotLabel(index: number, stack: InventorySlot | null, view: SlotView = stack ? 'filled' : 'empty'): string {
  const n = index + 1;
  if (!stack) return `Satchel slot ${n}: empty`;
  const name = itemNameOf(stack);
  const qty = stack.quantity > 1 ? `, ${stack.quantity}` : '';
  return `Satchel slot ${n}: ${name}${qty}${view === 'pending' ? ', waiting for confirmation' : ''}`;
}

// ---- unpack range -------------------------------------------------------------

export interface Place {
  x: number;
  y: number;
}

/** True when `position` is within `rangeUnits` of any place a satchel can be unpacked (waystone, own campfire, island spawn). The server decides; this only drives the offer. */
export function inUnpackRange(position: Place, places: readonly Place[], rangeUnits: number): boolean {
  return places.some((p) => Math.hypot(p.x - position.x, p.y - position.y) <= rangeUnits);
}

/** A short fingerprint of what is packed; the unpack hint shows once per distinct satchel content, not on every join. */
export const satchelSignature = (slots: SatchelSlots): string => slots.map((s) => (s ? `${s.itemId}x${s.quantity}` : '-')).join('|');

/** The "you can unpack here" hint: alive, in range, something packed, and not already shown for this exact content. */
export function shouldHintUnpack(input: { lastHinted: string | null; signature: string; inRange: boolean; satchelEmpty: boolean; alive: boolean }): boolean {
  return input.lastHinted !== input.signature && input.inRange && !input.satchelEmpty && input.alive;
}

// ---- sources ------------------------------------------------------------------

export type SourceRef = PackSource;

export const sameSource = (a: SourceRef, b: SourceRef): boolean => a.kind === b.kind && a.slot === b.slot;
