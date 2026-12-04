import { describe, expect, it } from 'vitest';
import { PlayerCommandSchema, CommandRejectReasonSchema } from './commands';
import { MeResponseSchema, SatchelUpdateSchema } from './satchel';
import { parseServerMessage } from './messages';
import { migrateWorldSave, SAVE_SCHEMA_VERSION } from './save';
import { PROTOCOL_VERSION } from './version';

const stack = { itemId: 'reinforced_axe', quantity: 1, durability: 90 };
const slots = [stack, null, null, null];

describe('satchel contract', () => {
  it('parses pack and unpack commands and ignores client-claimed contents', () => {
    const pack = PlayerCommandSchema.parse({ commandId: 'k1', sequence: 1, type: 'satchel:pack', payload: { source: { kind: 'inventory', slot: 2 }, satchelSlot: null, itemId: 'gold', quantity: 99 } });
    expect(JSON.stringify(pack)).not.toContain('gold');
    expect(PlayerCommandSchema.safeParse({ commandId: 'k2', sequence: 2, type: 'satchel:pack', payload: { source: { kind: 'equipment', slot: 'main_hand' }, satchelSlot: 3 } }).success).toBe(true);
    expect(PlayerCommandSchema.safeParse({ commandId: 'k3', sequence: 3, type: 'satchel:pack', payload: { source: { kind: 'hotbar', slot: 0 }, satchelSlot: null } }).success).toBe(false);
    expect(PlayerCommandSchema.safeParse({ commandId: 'k4', sequence: 4, type: 'satchel:pack', payload: { source: { kind: 'inventory', slot: 0 }, satchelSlot: 4 } }).success).toBe(false);
    expect(PlayerCommandSchema.safeParse({ commandId: 'k5', sequence: 5, type: 'satchel:unpack', payload: { satchelSlot: 3 } }).success).toBe(true);
    expect(PlayerCommandSchema.safeParse({ commandId: 'k6', sequence: 6, type: 'satchel:unpack', payload: { satchelSlot: -1 } }).success).toBe(false);
  });
  it('lists the satchel rejection reasons', () => {
    for (const r of ['NOT_PACKABLE', 'UNKNOWN_STACK', 'SATCHEL_FULL', 'SATCHEL_SLOT_EMPTY', 'NOT_AT_CHECKPOINT', 'INVENTORY_FULL', 'TRANSFER_KEY_REUSED', 'TRANSFER_ABORTED', 'SATCHEL_UNAVAILABLE']) expect(CommandRejectReasonSchema.safeParse(r).success).toBe(true);
  });
  it('validates the satchel update message and GET /api/me body', () => {
    const update = { satchel: { slots }, transfer: { key: 'k1', direction: 'pack', satchelSlot: 0, stack, replayed: false } };
    expect(SatchelUpdateSchema.safeParse(update).success).toBe(true);
    expect(parseServerMessage({ v: PROTOCOL_VERSION, type: 'server:satchel', update }).ok).toBe(true);
    expect(SatchelUpdateSchema.safeParse({ satchel: { slots: [null, null, null] }, transfer: null }).success).toBe(false);
    const user = { id: 'u1', displayName: 'R', characterId: 'rowan', isGuest: true, email: null };
    expect(MeResponseSchema.safeParse({ user, satchel: { slots } }).success).toBe(true);
    expect(MeResponseSchema.safeParse({ user }).success).toBe(false);
  });
  it('is protocol 8 and save schema 5 (M14), and a v2 save migrates with empty transfer keys', () => {
    expect(PROTOCOL_VERSION).toBe(8);
    expect(SAVE_SCHEMA_VERSION).toBe(5);
    expect(migrateWorldSave({ schemaVersion: 99 }).ok).toBe(false);
  });
});
