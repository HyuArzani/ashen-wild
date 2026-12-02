import { describe, expect, it } from 'vitest';
import { createAuthApi, describeAuthError } from './authApi';

const user = { id: 'u_1', displayName: 'Wren', characterId: 'rowan', isGuest: true, email: null };
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('describeAuthError', () => {
  it('states the real lockout rule for sign-in', () => {
    const m = describeAuthError('rate_limited', undefined, 'login');
    expect(m).toMatch(/5/);
    expect(m).toMatch(/15 minutes/);
    expect(m).not.toMatch(/a minute/);
  });
  it('says guest limits are per hour', () => {
    expect(describeAuthError('rate_limited', undefined, 'guest')).toMatch(/hour/);
  });
  it('turns validator text into player sentences', () => {
    expect(describeAuthError('invalid_input', 'email: Invalid email address', 'register')).toBe('Enter a valid email address.');
    expect(describeAuthError('invalid_input', 'password: password must be at least 10 characters', 'register')).toMatch(/at least 10 characters/);
    expect(describeAuthError('invalid_input', 'password: String must contain at least 1 character(s)', 'login')).toBe('Enter your password.');
    expect(describeAuthError('invalid_input', 'body: weird')).not.toMatch(/body:/);
  });
});

describe('authApi', () => {
  it('parses a user response and sends same-origin JSON', async () => {
    let seen: { url: string; init?: RequestInit } | null = null;
    const api = createAuthApi(async (url, init) => {
      seen = { url, init };
      return json(201, { user });
    });
    const r = await api.guest();
    expect(r).toEqual({ ok: true, value: user });
    expect(seen!.url).toBe('/api/auth/guest');
    expect(seen!.init?.credentials).toBe('same-origin');
    expect(seen!.init?.method).toBe('POST');
  });

  it('omits an empty display name on register', async () => {
    let body = '';
    const api = createAuthApi(async (_u, init) => {
      body = String(init?.body);
      return json(201, { user });
    });
    await api.register('a@b.co', 'longenoughpw');
    expect(JSON.parse(body)).toEqual({ email: 'a@b.co', password: 'longenoughpw' });
  });

  it.each([
    [401, 'invalid_credentials'],
    [409, 'email_taken'],
    [429, 'rate_limited'],
    [400, 'invalid_input'],
    [500, 'internal'],
  ] as const)('maps %i with code %s to a readable message', async (status, code) => {
    const api = createAuthApi(async () => json(status, { error: { code, message: 'server text' } }));
    const r = await api.login('a@b.co', 'x');
    expect(r).toMatchObject({ ok: false, code, status });
    if (!r.ok) expect(r.message).toBe(describeAuthError(code, 'server text', 'login'));
  });

  it('falls back to the HTTP status when the error body is not the contract', async () => {
    const api = createAuthApi(async () => new Response('<html>', { status: 429 }));
    expect(await api.login('a@b.co', 'x')).toMatchObject({ ok: false, code: 'rate_limited' });
  });

  it('reports a failed fetch as network', async () => {
    const api = createAuthApi(async () => {
      throw new TypeError('failed');
    });
    expect(await api.me()).toMatchObject({ ok: false, code: 'network', status: 0 });
  });

  it('rejects a success body that is not a user', async () => {
    const api = createAuthApi(async () => json(200, { nope: true }));
    expect(await api.me()).toMatchObject({ ok: false, code: 'bad_response' });
  });

  it('treats 204 logout as success and reads a ticket', async () => {
    const out = createAuthApi(async () => new Response(null, { status: 204 }));
    expect(await out.logout()).toEqual({ ok: true, value: true });
    const t = createAuthApi(async () => json(200, { ticket: 'v1.a.b', expiresAt: 5 }));
    expect(await t.ticket()).toEqual({ ok: true, value: { ticket: 'v1.a.b', expiresAt: 5 } });
  });
});
