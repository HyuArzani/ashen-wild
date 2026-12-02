import { describe, expect, it } from 'vitest';
import { AUTH_ERROR_STATUS, AuthErrorCodeSchema, LoginRequestSchema, ProfilePatchSchema, RegisterRequestSchema, TicketPayloadSchema } from './auth';

describe('auth contract', () => {
  it('normalises email and enforces password length', () => {
    expect(RegisterRequestSchema.parse({ email: ' A@B.Co ', password: 'x'.repeat(10) }).email).toBe('a@b.co');
    expect(RegisterRequestSchema.safeParse({ email: 'a@b.co', password: 'short' }).success).toBe(false);
    expect(LoginRequestSchema.safeParse({ email: 'nope', password: 'x' }).success).toBe(false);
  });
  it('requires at least one profile field', () => {
    expect(ProfilePatchSchema.safeParse({}).success).toBe(false);
    expect(ProfilePatchSchema.safeParse({ displayName: 'Rowan' }).success).toBe(true);
  });
  it('maps every error code to a status', () => {
    for (const code of AuthErrorCodeSchema.options) expect(AUTH_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
  });
  it('validates a ticket payload', () => {
    const p = { userId: 'u1', displayName: 'R', characterId: 'rowan', isGuest: true, iat: 1, exp: 2 };
    expect(TicketPayloadSchema.safeParse(p).success).toBe(true);
    expect(TicketPayloadSchema.safeParse({ ...p, exp: undefined }).success).toBe(false);
  });
});
