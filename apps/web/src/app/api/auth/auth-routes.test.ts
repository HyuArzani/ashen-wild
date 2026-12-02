import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { SESSION_COOKIE_NAME, TicketResponseSchema } from '@ashen/protocol';
import { verifyTicket } from '@ashen/accounts';
import { isSecureRequest } from '../_lib/session';

// the routes pick their store and secret from the environment when first used
process.env.ASHEN_DATA_DIR = mkdtempSync(join(tmpdir(), 'ashen-web-auth-'));
process.env.ASHEN_TICKET_SECRET = 'route-test-ticket-secret-32-characters!';
delete process.env.DATABASE_URL;

type Handler = (req: Request) => Promise<Response>;
let h: Record<string, Record<string, Handler>>;

beforeAll(async () => {
  h = {
    register: await import('./register/route'),
    login: await import('./login/route'),
    guest: await import('./guest/route'),
    upgrade: await import('./upgrade/route'),
    logout: await import('./logout/route'),
    me: await import('./me/route'),
    ticket: await import('./ticket/route'),
  } as never;
});

const call = (handler: Handler | undefined, method: string, body?: unknown, cookie?: string): Promise<Response> =>
  (handler as Handler)(new Request('http://x/api', { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), 'x-forwarded-for': '7.7.7.7' }, body: body === undefined ? undefined : JSON.stringify(body) }));

const withHeaders = (handler: Handler | undefined, headers: Record<string, string>, url = 'http://x/api'): Promise<Response> =>
  (handler as Handler)(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }));

const cookieOf = (res: Response): string => (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

describe('auth routes', () => {
  it('guest -> me -> ticket -> upgrade -> logout, same user id throughout', async () => {
    const g = await call(h.guest?.POST, 'POST', {});
    expect(g.status).toBe(201);
    const set = g.headers.get('set-cookie') ?? '';
    expect(set).toMatch(new RegExp(`^${SESSION_COOKIE_NAME}=`));
    expect(set).toMatch(/HttpOnly/i);
    expect(set).toMatch(/SameSite=lax/i);
    const cookie = cookieOf(g);
    const { user } = (await g.json()) as { user: { id: string; isGuest: boolean } };
    expect(user.isGuest).toBe(true);

    const me = await call(h.me?.GET, 'GET', undefined, cookie);
    expect(me.status).toBe(200);
    expect(((await me.json()) as { user: { id: string } }).user.id).toBe(user.id);

    const t = await call(h.ticket?.POST, 'POST', undefined, cookie);
    expect(t.status).toBe(200);
    const ticket = TicketResponseSchema.parse(await t.json());
    expect(verifyTicket(ticket.ticket, process.env.ASHEN_TICKET_SECRET as string)).toMatchObject({ userId: user.id, isGuest: true });

    const patch = await call(h.me?.PATCH, 'PATCH', { displayName: 'Kestrel', characterId: 'mira' }, cookie);
    expect(((await patch.json()) as { user: { displayName: string; characterId: string } }).user).toMatchObject({ displayName: 'Kestrel', characterId: 'mira' });

    const up = await call(h.upgrade?.POST, 'POST', { email: 'Guest@Example.com', password: 'a-long-password' }, cookie);
    expect(up.status).toBe(200);
    expect(((await up.json()) as { user: { id: string; isGuest: boolean; email: string } }).user).toMatchObject({ id: user.id, isGuest: false, email: 'guest@example.com' });
    expect((await call(h.upgrade?.POST, 'POST', { email: 'z@example.com', password: 'a-long-password' }, cookie)).status).toBe(403);

    expect((await call(h.logout?.POST, 'POST', undefined, cookie)).status).toBe(204);
    expect((await call(h.me?.GET, 'GET', undefined, cookie)).status).toBe(401);
    expect((await call(h.ticket?.POST, 'POST', undefined, cookie)).status).toBe(401);
  });

  it('register -> login, duplicate email, bad credentials and bad input map to the documented statuses', async () => {
    const body = { email: 'new@example.com', password: 'a-long-password', displayName: 'Newcomer' };
    expect((await call(h.register?.POST, 'POST', body)).status).toBe(201);
    const dup = await call(h.register?.POST, 'POST', body);
    expect(dup.status).toBe(409);
    expect(await dup.json()).toMatchObject({ error: { code: 'email_taken' } });
    const ok = await call(h.login?.POST, 'POST', { email: 'NEW@example.com', password: body.password });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('set-cookie')).toContain(SESSION_COOKIE_NAME);
    expect((await call(h.login?.POST, 'POST', { email: 'new@example.com', password: 'wrong-password' })).status).toBe(401);
    expect((await call(h.register?.POST, 'POST', { email: 'bad', password: 'short' })).status).toBe(400);
    expect((await call(h.upgrade?.POST, 'POST', { email: 'a@b.co', password: 'a-long-password' })).status).toBe(401);
  });

  it('marks the session cookie Secure only on https requests (M9-09)', async () => {
    const lan = (await withHeaders(h.guest?.POST, { 'x-forwarded-for': '1.1.1.1' }, 'http://192.168.1.5:3000/api/auth/guest')).headers.get('set-cookie') ?? '';
    expect(lan).not.toMatch(/Secure/i);
    const proxied = (await withHeaders(h.guest?.POST, { 'x-forwarded-for': '1.1.1.2', 'x-forwarded-proto': 'https' })).headers.get('set-cookie') ?? '';
    expect(proxied).toMatch(/Secure/i);
    const direct = (await withHeaders(h.guest?.POST, { 'x-forwarded-for': '1.1.1.3' }, 'https://game.example/api/auth/guest')).headers.get('set-cookie') ?? '';
    expect(direct).toMatch(/Secure/i);
    const plainBehindProxy = (await withHeaders(h.guest?.POST, { 'x-forwarded-for': '1.1.1.4', 'x-forwarded-proto': 'http' }, 'https://x/api')).headers.get('set-cookie') ?? '';
    expect(plainBehindProxy).not.toMatch(/Secure/i);
  });

  it('honours ASHEN_COOKIE_SECURE as an explicit override', () => {
    const req = new Request('http://x/api');
    expect(isSecureRequest(req, { ASHEN_COOKIE_SECURE: 'true' } as never)).toBe(true);
    expect(isSecureRequest(new Request('https://x/api'), { ASHEN_COOKIE_SECURE: 'false' } as never)).toBe(false);
    expect(isSecureRequest(req, {} as never)).toBe(false);
  });
});
