import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { CreateWorldResponseSchema, JoinWorldResponseSchema, LookupWorldResponseSchema, ListWorldsResponseSchema, WorldErrorBodySchema, WorldRowSchema, type WorldRow } from '@ashen/protocol';

// the routes pick their stores and secret from the environment when first used
process.env.ASHEN_DATA_DIR = mkdtempSync(pathJoin(tmpdir(), 'ashen-web-worlds-'));
process.env.ASHEN_TICKET_SECRET = 'route-test-ticket-secret-32-characters!';
delete process.env.DATABASE_URL;

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
let auth: Record<string, Record<string, Handler>>;
let worlds: Record<string, Handler>;
let lookup: Record<string, Handler>;
let joinRoute: Record<string, Handler>;

beforeAll(async () => {
  auth = { register: await import('../auth/register/route'), guest: await import('../auth/guest/route') } as never;
  worlds = (await import('./route')) as never;
  lookup = (await import('./lookup/route')) as never;
  joinRoute = (await import('./[id]/join/route')) as never;
});

const req = (method: string, url: string, body?: unknown, cookie?: string): Request =>
  new Request(`http://x${url}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), 'x-forwarded-for': '9.9.9.9' }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookieOf = (res: Response): string => (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
let n = 0;
const signUp = async (): Promise<string> => {
  n += 1;
  return cookieOf(await (auth.register?.POST as Handler)(req('POST', '/api/auth/register', { email: `w${n}@x.test`, password: 'correct horse battery', displayName: `Player ${n}` })));
};
const guest = async (): Promise<string> => cookieOf(await (auth.guest?.POST as Handler)(req('POST', '/api/auth/guest', {})));
const create = (cookie: string | undefined, body: unknown): Promise<Response> => (worlds.POST as Handler)(req('POST', '/api/worlds', body, cookie));
const list = async (cookie: string, query = ''): Promise<WorldRow[]> => ListWorldsResponseSchema.parse(await (await (worlds.GET as Handler)(req('GET', `/api/worlds${query}`, undefined, cookie))).json()).worlds;
const joinWorld = (cookie: string | undefined, id: string, body: unknown): Promise<Response> => (joinRoute.POST as Handler)(req('POST', `/api/worlds/${id}/join`, body, cookie), { params: Promise.resolve({ id }) });
const errorCode = async (res: Response): Promise<string> => WorldErrorBodySchema.parse(await res.json()).error.code;

import { rollIslandPlan } from '@ashen/worldgen';

describe('world routes', () => {
  it('M13: creation rolls the island count from the seed, stores it, and the list returns it as islandCount', async () => {
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const created: { id: string; seed: number; islandCount: number | undefined }[] = [];
    const owners = new Map<number, string>();
    for (const seed of seeds) {
      // one account per world: creation is rate limited per account
      const owner = await signUp();
      owners.set(seed, owner);
      const res = await create(owner, { name: `Plan ${seed}`, maxPlayers: 2, visibility: 'public', seed });
      expect(res.status).toBe(201);
      const world = CreateWorldResponseSchema.parse(await res.json()).world;
      created.push({ id: world.id, seed, islandCount: world.islandCount });
    }
    for (const c of created) expect(c.islandCount, `seed ${c.seed}`).toBe(rollIslandPlan(c.seed).length);
    for (const c of created) {
      const listed = await list(owners.get(c.seed) as string, '?tab=mine');
      expect(listed.find((w) => w.id === c.id)?.islandCount).toBe(c.islandCount);
    }
    expect(new Set(created.map((c) => c.islandCount)).size).toBeGreaterThan(1);
  });

  it('requires a session on every route', async () => {
    expect((await create(undefined, { name: 'x', maxPlayers: 2, visibility: 'public' })).status).toBe(401);
    expect((await (worlds.GET as Handler)(req('GET', '/api/worlds'))).status).toBe(401);
    expect((await (lookup.POST as Handler)(req('POST', '/api/worlds/lookup', { code: 'ABCDEF' }))).status).toBe(401);
    expect((await joinWorld(undefined, 'w', { characterId: 'rowan' })).status).toBe(401);
  });

  it('refuses guest creates with 403 guest_forbidden and validates input with 400', async () => {
    const res = await create(await guest(), { name: 'x', maxPlayers: 2, visibility: 'public' });
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('guest_forbidden');
    const owner = await signUp();
    for (const bad of [{ name: '', maxPlayers: 2, visibility: 'public' }, { name: 'ok', maxPlayers: 5, visibility: 'public' }, { name: 'ok', maxPlayers: 2, visibility: 'friends' }]) {
      const r = await create(owner, bad);
      expect(r.status).toBe(400);
      expect(await errorCode(r)).toBe('invalid_input');
    }
  });

  it('creates, lists, joins and looks up over HTTP, with status codes from WORLD_ERROR_STATUS', async () => {
    const owner = await signUp();
    const pub = await create(owner, { name: '  Route Public  ', maxPlayers: 2, visibility: 'public', seed: 7 });
    expect(pub.status).toBe(201);
    const pubWorld = CreateWorldResponseSchema.parse(await pub.json()).world;
    expect(pubWorld).toMatchObject({ name: 'Route Public', maxPlayers: 2, online: 0, members: 1, status: 'open', ownerDisplayName: expect.any(String) });
    expect(pubWorld.code).toBeUndefined();

    const priv = CreateWorldResponseSchema.parse(await (await create(owner, { name: 'Route Private', maxPlayers: 4, visibility: 'private' })).json()).world;
    expect(priv.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);

    // the owner re-enters their own world: 200 with a member that parses (numeric joinedAt)
    const ownerJoin = await joinWorld(owner, pubWorld.id, { characterId: 'rowan' });
    expect(ownerJoin.status).toBe(200);
    const ownerBody = JoinWorldResponseSchema.parse(await ownerJoin.json());
    expect(typeof ownerBody.member.joinedAt).toBe('number');
    expect(ownerBody.member.userId).toBeTruthy();

    const other = await signUp();
    const all = await list(other, '?tab=all&q=route');
    expect(all.map((w) => w.id)).toContain(pubWorld.id);
    expect(all.map((w) => w.id)).not.toContain(priv.id);

    const looked = await (lookup.POST as Handler)(req('POST', '/api/worlds/lookup', { code: priv.code }, other));
    expect(looked.status).toBe(200);
    expect(LookupWorldResponseSchema.parse(await looked.json()).world.id).toBe(priv.id);
    expect((await (lookup.POST as Handler)(req('POST', '/api/worlds/lookup', { code: 'AAAAAA' }, other))).status).toBe(404);
    expect((await (lookup.POST as Handler)(req('POST', '/api/worlds/lookup', { code: 'nope' }, other))).status).toBe(400);

    const noCode = await joinWorld(other, priv.id, { characterId: 'mira' });
    expect(noCode.status).toBe(403);
    expect(await errorCode(noCode)).toBe('bad_code');
    const ok = JoinWorldResponseSchema.parse(await (await joinWorld(other, priv.id, { characterId: 'mira', code: priv.code })).json());
    expect(ok.member.characterId).toBe('mira');
    expect(ok.world.characterId).toBe('mira');
    const again = JoinWorldResponseSchema.parse(await (await joinWorld(other, priv.id, { characterId: 'rowan' })).json());
    expect(again.member.characterId).toBe('mira');

    const mine = await list(other, '?tab=mine');
    expect(mine.map((w) => w.id)).toEqual([priv.id]);
    expect(mine[0]).toMatchObject({ checkpointIslandId: 'island_0', lastPlayedAt: null, characterId: 'mira' });
    expect(mine[0]?.code).toBeUndefined();

    const missing = await joinWorld(other, 'does-not-exist', { characterId: 'rowan' });
    expect(missing.status).toBe(404);
    expect(await errorCode(missing)).toBe('world_not_found');
    expect((await (worlds.GET as Handler)(req('GET', '/api/worlds?tab=bogus', undefined, other))).status).toBe(400);
  });
});
