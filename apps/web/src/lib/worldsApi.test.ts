import { describe, expect, it } from 'vitest';
import type { WorldRow } from '@ashen/protocol';
import { createWorldsApi, listQueryString } from './worldsApi';

const world: WorldRow = {
  id: 'w_1',
  name: 'Ember Reach',
  ownerDisplayName: 'Wren',
  maxPlayers: 4,
  online: 1,
  members: 2,
  visibility: 'public',
  status: 'open',
  objectives: null,
  createdAt: 1_700_000_000_000,
};
const member = { worldId: 'w_1', userId: 'u_1', characterId: 'rowan', joinedAt: 1_700_000_000_000, lastPlayedAt: null };
const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const err = (status: number, code: string): Response => json(status, { error: { code, message: 'server text' } });

function capture(res: Response | Error) {
  const seen: { url: string; init?: RequestInit }[] = [];
  const api = createWorldsApi(async (url, init) => {
    seen.push({ url, init });
    if (res instanceof Error) throw res;
    return res.clone();
  });
  return { api, seen };
}

describe('listQueryString', () => {
  it('sends tab, trimmed q and cursor only when set', () => {
    expect(listQueryString({ tab: 'all' })).toBe('?tab=all');
    expect(listQueryString({ tab: 'mine', q: '  ember ', cursor: 'abc' })).toBe('?tab=mine&q=ember&cursor=abc');
    expect(listQueryString({ tab: 'all', q: '   ', cursor: null })).toBe('?tab=all');
  });
});

describe('worldsApi', () => {
  it('lists with the session cookie', async () => {
    const { api, seen } = capture(json(200, { worlds: [world], nextCursor: 'n1' }));
    const r = await api.list({ tab: 'all', q: 'em' });
    expect(r).toEqual({ ok: true, value: { worlds: [world], nextCursor: 'n1' } });
    expect(seen[0]?.url).toBe('/api/worlds?tab=all&q=em');
    expect(seen[0]?.init?.credentials).toBe('same-origin');
    expect(seen[0]?.init?.method).toBe('GET');
  });

  it('creates and returns the world', async () => {
    const { api, seen } = capture(json(201, { world }));
    const r = await api.create({ name: 'Ember Reach', maxPlayers: 4, visibility: 'public' });
    expect(r).toEqual({ ok: true, value: world });
    expect(seen[0]?.url).toBe('/api/worlds');
    expect(JSON.parse(String(seen[0]?.init?.body))).toEqual({ name: 'Ember Reach', maxPlayers: 4, visibility: 'public' });
  });

  it('a guest create is refused with the guest message', async () => {
    const r = await capture(err(403, 'guest_forbidden')).api.create({ name: 'x', maxPlayers: 2, visibility: 'public' });
    expect(r).toMatchObject({ ok: false, code: 'guest_forbidden', status: 403 });
    if (!r.ok) expect(r.message).toMatch(/Guests can join/);
  });

  it('lookup posts the code; 404 and 429 get their own text', async () => {
    const found = capture(json(200, { world }));
    expect((await found.api.lookup('ABC234')).ok).toBe(true);
    expect(found.seen[0]?.url).toBe('/api/worlds/lookup');
    expect(JSON.parse(String(found.seen[0]?.init?.body))).toEqual({ code: 'ABC234' });

    const missing = await capture(err(404, 'world_not_found')).api.lookup('ABC234');
    expect(missing).toMatchObject({ ok: false, code: 'world_not_found' });
    if (!missing.ok) expect(missing.message).toMatch(/code/);

    const limited = await capture(err(429, 'rate_limited')).api.lookup('ABC234');
    expect(limited).toMatchObject({ ok: false, code: 'rate_limited', status: 429 });
    if (!limited.ok) expect(limited.message).toMatch(/Too many.*a few minutes/);
  });

  it('join returns world and member; the character comes from the member', async () => {
    const { api, seen } = capture(json(200, { world, member }));
    const r = await api.join('w_1', { characterId: 'rowan', code: 'ABC234' });
    expect(r.ok && r.value.member.characterId).toBe('rowan');
    expect(seen[0]?.url).toBe('/api/worlds/w_1/join');
    expect(seen[0]?.init?.method).toBe('POST');
  });

  it('a full world says how many players are online', async () => {
    const r = await capture(err(409, 'world_full')).api.join('w_1', { characterId: 'rowan' }, { online: 4, maxPlayers: 4 });
    expect(r).toMatchObject({ ok: false, code: 'world_full', status: 409 });
    if (!r.ok) expect(r.message).toContain('4/4 players online');
  });

  it('falls back on the status when the body is not the contract', async () => {
    const r = await capture(new Response('<html>', { status: 401 })).api.list({ tab: 'mine' });
    expect(r).toMatchObject({ ok: false, code: 'unauthenticated', status: 401 });
  });

  it('reports network failures and malformed success bodies', async () => {
    expect(await capture(new TypeError('offline')).api.list({ tab: 'all' })).toMatchObject({ ok: false, code: 'network', status: 0 });
    expect(await capture(json(200, { nope: true })).api.list({ tab: 'all' })).toMatchObject({ ok: false, code: 'bad_response' });
  });
});
