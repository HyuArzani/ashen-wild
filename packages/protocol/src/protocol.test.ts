import { describe, expect, it } from 'vitest';
import { PlayerCommandSchema } from './commands';
import { parseClientMessage, parseServerMessage } from './messages';
import { PROTOCOL_VERSION } from './version';

describe('protocol messages', () => {
  it('parses a world hello and drops the removed create and code kinds', () => {
    const base = { v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION };
    expect(parseClientMessage({ ...base, join: { kind: 'world', ticket: 'v1.payload.sig', worldId: 'w1' } }).ok).toBe(true);
    expect(parseClientMessage({ ...base, join: { kind: 'code', ticket: 't', code: 'ABC234' } }).ok).toBe(false);
    expect(parseClientMessage({ ...base, join: { kind: 'create', ticket: 't', seed: 1, templateId: 'hearth_isle' } }).ok).toBe(false);
  });

  it('rejects a world join without a ticket and strips client identity', () => {
    const base = { v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION };
    expect(parseClientMessage({ ...base, join: { kind: 'world', worldId: 'w1', userId: 'u', displayName: 'x', characterId: 'rowan' } }).ok).toBe(false);
    const ok = parseClientMessage({ ...base, join: { kind: 'world', ticket: 't', worldId: 'w1', userId: 'evil', characterId: 'mira' } });
    expect(ok.ok && JSON.stringify(ok.value)).not.toContain('evil');
    expect(ok.ok && JSON.stringify(ok.value)).not.toContain('mira');
  });

  it('rejects unknown message types and never throws', () => {
    expect(parseClientMessage({ v: 1, type: 'client:cheat', gold: 999 }).ok).toBe(false);
    expect(parseClientMessage('not json').ok).toBe(false);
    expect(parseClientMessage(null).ok).toBe(false);
  });

  it('rejects movement vectors longer than unit length', () => {
    const cmd = {
      commandId: 'c1',
      sequence: 1,
      type: 'player:move',
      payload: { move: { x: 1, y: 1 }, facing: 'se', clientTick: 10 },
    };
    expect(PlayerCommandSchema.safeParse(cmd).success).toBe(false);
    const diag = { ...cmd, payload: { ...cmd.payload, move: { x: Math.SQRT1_2, y: Math.SQRT1_2 } } };
    expect(PlayerCommandSchema.safeParse(diag).success).toBe(true);
  });

  it('does not accept client-supplied damage or yields', () => {
    const attack = { commandId: 'c2', sequence: 2, type: 'player:attack', payload: { facing: 'n', damage: 9999 } };
    const parsed = PlayerCommandSchema.safeParse(attack);
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.payload).toEqual({ facing: 'n' });
  });

  it('only accepts known recipe ids in craft requests', () => {
    const craft = { commandId: 'c3', sequence: 3, type: 'craft:request', payload: { recipeId: 'infinite_gold', stationEntityId: null } };
    expect(PlayerCommandSchema.safeParse(craft).success).toBe(false);
  });

  it('parses a server ack with a rejection reason', () => {
    const result = parseServerMessage({ v: 1, type: 'server:ack', sequence: 3, result: { status: 'rejected', reason: 'INVENTORY_FULL' } });
    expect(result.ok).toBe(true);
  });
});
