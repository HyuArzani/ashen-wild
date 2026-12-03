import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { MeResponseSchema } from '@ashen/protocol';

process.env.ASHEN_DATA_DIR = mkdtempSync(join(tmpdir(), 'ashen-web-me-'));
process.env.ASHEN_TICKET_SECRET = 'route-test-ticket-secret-32-characters!';
delete process.env.DATABASE_URL;

type Handler = (req: Request) => Promise<Response>;
let me: Handler;
let guest: Handler;

beforeAll(async () => {
  me = ((await import('./route')) as { GET: Handler }).GET;
  guest = ((await import('../auth/guest/route')) as { POST: Handler }).POST;
});

const get = (cookie?: string): Promise<Response> => me(new Request('http://x/api/me', { headers: cookie ? { cookie } : {} }));

describe('GET /api/me', () => {
  it('401 without a session', async () => {
    const res = await get();
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('unauthenticated');
  });

  it('a guest gets { user, satchel } with four empty slots, then sees what the game server wrote', async () => {
    const g = await guest(new Request('http://x/api/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '8.8.8.8' }, body: '{}' }));
    const cookie = (g.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const { user } = (await g.json()) as { user: { id: string; isGuest: boolean } };
    const res = await get(cookie);
    expect(res.status).toBe(200);
    const body = MeResponseSchema.parse(await res.json());
    expect(body.user).toMatchObject({ id: user.id, isGuest: true });
    expect(body.satchel.slots).toEqual([null, null, null, null]);

    // the game server's file layout: satchels/<userId>.json
    const axe = { itemId: 'reinforced_axe', quantity: 1, durability: 61 };
    mkdirSync(join(process.env.ASHEN_DATA_DIR as string, 'satchels'), { recursive: true });
    writeFileSync(join(process.env.ASHEN_DATA_DIR as string, 'satchels', `${encodeURIComponent(user.id)}.json`), JSON.stringify({ slots: [null, axe, null, null], transfers: [] }));
    expect(MeResponseSchema.parse(await (await get(cookie)).json()).satchel.slots[1]).toEqual(axe);
  });
});
