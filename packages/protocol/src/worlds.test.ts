import { describe, expect, it } from 'vitest';
import { parseClientMessage } from './messages';
import { CreateWorldRequestSchema, JoinWorldRequestSchema, ListWorldsQuerySchema, WORLD_ERROR_STATUS, WorldErrorCodeSchema } from './worlds';
import { PROTOCOL_VERSION } from './version';

describe('world directory contract', () => {
  it('validates create requests', () => {
    expect(CreateWorldRequestSchema.safeParse({ name: '  Ash  ', maxPlayers: 4, visibility: 'private' }).data?.name).toBe('Ash');
    expect(CreateWorldRequestSchema.safeParse({ name: '', maxPlayers: 2, visibility: 'public' }).success).toBe(false);
    expect(CreateWorldRequestSchema.safeParse({ name: 'x', maxPlayers: 5, visibility: 'public' }).success).toBe(false);
  });
  it('defaults the list tab and checks codes on join', () => {
    expect(ListWorldsQuerySchema.parse({}).tab).toBe('all');
    expect(JoinWorldRequestSchema.safeParse({ characterId: 'x', code: 'abc' }).success).toBe(false);
  });
  it('maps every error code to a status', () => {
    for (const code of WorldErrorCodeSchema.options) expect(WORLD_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
  });
  it('accepts a world-id hello', () => {
    const msg = { v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION, join: { kind: 'world', ticket: 't', worldId: 'w1' } };
    expect(parseClientMessage(msg).ok).toBe(true);
  });
});
