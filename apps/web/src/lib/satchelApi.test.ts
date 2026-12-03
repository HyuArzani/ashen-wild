import { describe, expect, it } from 'vitest';
import { createSatchelApi } from './satchelApi';

const user = { id: 'u_1', displayName: 'Wren', characterId: 'rowan', isGuest: false, email: 'w@example.com', createdAt: 1_700_000_000_000 };
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('satchelApi.me', () => {
  it('parses the satchel', async () => {
    const slots = [{ itemId: 'branch', quantity: 3 }, null, null, null];
    const res = await createSatchelApi(async () => json(200, { user, satchel: { slots } })).me();
    expect(res).toEqual({ ok: true, satchel: { slots } });
  });

  it('reports 401, network and malformed answers as values', async () => {
    expect(await createSatchelApi(async () => json(401, { error: { code: 'unauthenticated', message: 'x' } })).me()).toMatchObject({ ok: false, message: expect.stringMatching(/sign-in/i) });
    expect(await createSatchelApi(async () => Promise.reject(new Error('down'))).me()).toMatchObject({ ok: false, message: expect.stringMatching(/reach/i) });
    expect(await createSatchelApi(async () => json(200, { user, satchel: { slots: [null] } })).me()).toMatchObject({ ok: false });
    expect(await createSatchelApi(async () => json(500, {})).me()).toMatchObject({ ok: false });
  });
});
