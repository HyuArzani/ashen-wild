import { describe, expect, it } from 'vitest';
import { emptySatchelSlots, type InventorySlot } from '@ashen/game-core';
import type { SatchelUpdate } from '@ashen/protocol';
import {
  applySatchelUpdate,
  beginTransfer,
  canLeave,
  freeSlotCount,
  initialSatchel,
  inUnpackRange,
  lowestFreeSlot,
  NO_SATCHEL,
  planPack,
  packBlock,
  retryable,
  satchelRejectText,
  satchelSignature,
  satchelSlotLabel,
  settleApplied,
  settleRejected,
  shouldHintUnpack,
  slotStack,
  slotView,
  withSlots,
} from './satchel';

const branch: InventorySlot = { itemId: 'branch', quantity: 5 };
const campfireKit: InventorySlot = { itemId: 'campfire_kit', quantity: 1 };
const slots = (...stacks: (InventorySlot | null)[]) => [...stacks, null, null, null, null].slice(0, 4) as ReturnType<typeof emptySatchelSlots>;
const update = (s: ReturnType<typeof emptySatchelSlots>, key: string | null, replayed = false): SatchelUpdate => ({
  satchel: { slots: s },
  transfer: key ? { key, direction: 'pack', satchelSlot: 0, stack: branch, replayed } : null,
});

describe('packability copy', () => {
  it('lets ordinary items through and explains structure kits', () => {
    expect(packBlock(branch)).toBeNull();
    expect(packBlock(null)).toBeNull();
    expect(packBlock(campfireKit)).toEqual({ reason: 'kit', text: 'Structure kits stay behind' });
  });

  it('never packs an item with no definition', () => {
    expect(packBlock({ itemId: 'not_an_item' })?.reason).toBe('unknown_item');
  });
});

describe('slot state', () => {
  it('shows a pack as pending until the ack, then as filled', () => {
    let st = initialSatchel(emptySatchelSlots());
    expect(slotView(st, 0)).toBe('empty');
    st = beginTransfer(st, { commandId: 'c1', direction: 'pack', satchelSlot: 0, stack: branch });
    expect(slotView(st, 0)).toBe('pending');
    expect(slotStack(st, 0)).toEqual(branch);
    expect(canLeave(st)).toBe(false);
    // server:satchel arrives first: the slot holds the stack but the transfer still waits for its ack
    st = applySatchelUpdate(st, update(slots(branch), 'c1'));
    expect(slotView(st, 0)).toBe('pending');
    expect(st.slots[0]).toEqual(branch);
    st = settleApplied(st, 'c1');
    expect(slotView(st, 0)).toBe('filled');
    expect(canLeave(st)).toBe(true);
  });

  it('treats a replayed key like a commit and clears it on the ack', () => {
    let st = beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'c1', direction: 'pack', satchelSlot: 0, stack: branch });
    st = applySatchelUpdate(st, update(slots(branch), 'c1', true));
    expect(st.pending[0]?.seen).toBe(true);
    expect(settleApplied(st, 'c1').pending).toEqual([]);
  });

  it('does not touch other transfers when an update has no matching key', () => {
    let st = beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'c1', direction: 'pack', satchelSlot: 0, stack: branch });
    st = applySatchelUpdate(st, update(slots(null, { itemId: 'stone', quantity: 2 }), null));
    expect(st.pending[0]?.seen).toBe(false);
    expect(st.slots[1]?.itemId).toBe('stone');
  });

  it('a rejection frees the slot and says why', () => {
    let st = beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'c1', direction: 'pack', satchelSlot: 2, stack: branch });
    st = settleRejected(st, 'c1', 'SATCHEL_FULL');
    expect(slotView(st, 2)).toBe('empty');
    expect(st.error?.text).toBe('The satchel is full');
    expect(retryable(st)).toBeNull();
    expect(canLeave(st)).toBe(true);
  });

  it('only SATCHEL_UNAVAILABLE and BUSY keep the same id for a retry', () => {
    const st = settleRejected(beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'c9', direction: 'unpack', satchelSlot: 0, stack: branch }), 'c9', 'SATCHEL_UNAVAILABLE');
    expect(retryable(st)).toBe('c9');
    expect(retryable(settleRejected(beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'c7', direction: 'pack', satchelSlot: 0, stack: branch }), 'c7', 'BUSY'))).toBe('c7');
    const aborted = settleRejected(beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'c8', direction: 'unpack', satchelSlot: 0, stack: branch }), 'c8', 'TRANSFER_ABORTED');
    expect(retryable(aborted)).toBeNull();
    expect(aborted.error?.text).toMatch(/try again/i);
  });

  it('ignores acks for transfers it does not know', () => {
    const st = initialSatchel(emptySatchelSlots());
    expect(settleApplied(st, 'x')).toBe(st);
    expect(settleRejected(st, 'x', 'BUSY')).toBe(st);
  });

  it('finds the lowest free slot, skipping slots that already wait for a pack', () => {
    let st = initialSatchel(slots(branch));
    expect(lowestFreeSlot(st)).toBe(1);
    st = beginTransfer(st, { commandId: 'a', direction: 'pack', satchelSlot: 1, stack: branch });
    expect(lowestFreeSlot(st)).toBe(2);
    for (const [i, id] of [[2, 'b'], [3, 'c']] as const) st = beginTransfer(st, { commandId: id, direction: 'pack', satchelSlot: i, stack: branch });
    expect(lowestFreeSlot(st)).toBeNull();
    expect(freeSlotCount(st)).toBe(0);
  });

  it('keeps pending transfers when the slots are replaced after a reconnect', () => {
    const st = withSlots(beginTransfer(NO_SATCHEL, { commandId: 'a', direction: 'pack', satchelSlot: 0, stack: branch }), slots(null, branch));
    expect(st.available).toBe(true);
    expect(st.pending).toHaveLength(1);
  });
});

describe('rejected packs stay visible', () => {
  it('keeps the error through unrelated acks, satchel refreshes and reconnects until the next action', () => {
    let st = beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'a', direction: 'pack', satchelSlot: 0, stack: branch });
    st = settleRejected(st, 'a', 'BUSY');
    const error = st.error;
    expect(error).not.toBeNull();
    // another world refreshed the satchel (transfer: null), a stray ack and a reconnect happen
    st = applySatchelUpdate(st, update(slots(null, branch), null));
    st = settleApplied(st, 'unknown');
    st = settleRejected(st, 'unknown', 'SATCHEL_FULL');
    st = withSlots(st, slots(null, branch));
    expect(st.error).toBe(error);
    expect(retryable(st)).toBe('a');
    // the next action clears it
    expect(beginTransfer(st, { commandId: 'b', direction: 'pack', satchelSlot: 0, stack: branch }).error).toBeNull();
  });
});

describe('pack slot choice (M12-07)', () => {
  it('names no slot unless the player picked one, so the server takes the lowest free slot', () => {
    const st = initialSatchel(slots(branch));
    expect(planPack(st, null)).toEqual({ payloadSlot: null, displaySlot: 1 });
    expect(planPack(st, 3)).toEqual({ payloadSlot: 3, displaySlot: 3 });
    expect(planPack(initialSatchel([branch, branch, branch, branch]), null)).toBeNull();
  });

  it('a retry after BUSY keeps the identical payload (null) and is drawn in the slot that is free now', () => {
    // tab 1 took slot 0 meanwhile: the failed unnamed pack is retried under the same key, drawn in slot 1
    let st = beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'k', direction: 'pack', satchelSlot: planPack(initialSatchel(emptySatchelSlots()), null)?.displaySlot ?? 0, stack: branch });
    st = settleRejected(st, 'k', 'BUSY');
    st = applySatchelUpdate(st, update(slots({ itemId: 'stone', quantity: 1 }), null));
    const retry = planPack(st, null);
    expect(retry).toEqual({ payloadSlot: null, displaySlot: 1 });
    st = beginTransfer(st, { commandId: 'k', direction: 'pack', satchelSlot: retry?.displaySlot ?? 0, stack: branch });
    expect(st.pending).toHaveLength(1);
    expect(st.pending[0]?.satchelSlot).toBe(1);
    expect(st.error).toBeNull();
  });

  it('moves the pending stack to the slot the server actually used', () => {
    let st = beginTransfer(initialSatchel(emptySatchelSlots()), { commandId: 'k', direction: 'pack', satchelSlot: 0, stack: branch });
    st = applySatchelUpdate(st, { satchel: { slots: slots(null, null, branch) }, transfer: { key: 'k', direction: 'pack', satchelSlot: 2, stack: branch, replayed: false } });
    expect(st.pending[0]?.satchelSlot).toBe(2);
  });
});

describe('leave gate', () => {
  it('opens only when every pack has settled', () => {
    let st = initialSatchel(emptySatchelSlots());
    expect(canLeave(st)).toBe(true);
    st = beginTransfer(st, { commandId: 'a', direction: 'pack', satchelSlot: 0, stack: branch });
    st = beginTransfer(st, { commandId: 'b', direction: 'pack', satchelSlot: 1, stack: branch });
    expect(canLeave(st)).toBe(false);
    st = settleApplied(st, 'a');
    expect(canLeave(st)).toBe(false);
    st = settleRejected(st, 'b', 'NOT_PACKABLE');
    expect(canLeave(st)).toBe(true);
  });
});

describe('copy', () => {
  it('has clear text for every reject reason the satchel can see', () => {
    for (const r of ['NOT_PACKABLE', 'UNKNOWN_STACK', 'SATCHEL_FULL', 'SATCHEL_SLOT_EMPTY', 'NOT_AT_CHECKPOINT', 'TRANSFER_KEY_REUSED', 'TRANSFER_ABORTED', 'SATCHEL_UNAVAILABLE', 'INVENTORY_FULL', 'NOT_ALIVE', 'BUSY']) {
      expect(satchelRejectText(r, 'unpack')).not.toMatch(/could not do that/);
    }
    expect(satchelRejectText('NOT_AT_CHECKPOINT', 'unpack')).toContain('waystone');
    expect(satchelRejectText('INVENTORY_FULL', 'unpack')).toContain('room');
    expect(satchelRejectText('SOMETHING_NEW', 'pack')).toMatch(/Try again/);
  });

  it('names slots for assistive tech', () => {
    expect(satchelSlotLabel(1, { itemId: 'branch', quantity: 1 })).toBe('Satchel slot 2: Branch');
    expect(satchelSlotLabel(0, branch)).toBe('Satchel slot 1: Branch, 5');
    expect(satchelSlotLabel(3, null)).toBe('Satchel slot 4: empty');
    expect(satchelSlotLabel(0, branch, 'pending')).toContain('waiting for confirmation');
  });
});

describe('unpack range', () => {
  const places = [{ x: 100, y: 100 }, { x: 500, y: 500 }];
  it('is true within the range of any place, inclusive', () => {
    expect(inUnpackRange({ x: 100, y: 148 }, places, 48)).toBe(true);
    expect(inUnpackRange({ x: 500, y: 452 }, places, 48)).toBe(true);
  });
  it('is false beyond the range or with no places', () => {
    expect(inUnpackRange({ x: 100, y: 149 }, places, 48)).toBe(false);
    expect(inUnpackRange({ x: 0, y: 0 }, [], 48)).toBe(false);
  });
});

describe('unpack hint', () => {
  const base = { lastHinted: null, signature: 'branchx5|-|-|-', inRange: true, satchelEmpty: false, alive: true };
  it('shows when alive, in range and something is packed', () => {
    expect(shouldHintUnpack(base)).toBe(true);
    expect(shouldHintUnpack({ ...base, inRange: false })).toBe(false);
    expect(shouldHintUnpack({ ...base, satchelEmpty: true })).toBe(false);
    expect(shouldHintUnpack({ ...base, alive: false })).toBe(false);
  });
  it('shows once per satchel content, not on every join', () => {
    expect(shouldHintUnpack({ ...base, lastHinted: 'branchx5|-|-|-' })).toBe(false);
    expect(shouldHintUnpack({ ...base, lastHinted: 'stonex3|-|-|-' })).toBe(true);
  });
  it('fingerprints the packed stacks', () => {
    expect(satchelSignature(slots(branch))).toBe('branchx5|-|-|-');
    expect(satchelSignature(emptySatchelSlots())).toBe('-|-|-|-');
  });
});
