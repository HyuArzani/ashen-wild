import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAuthService, createFileUserStore, createLimiter, hashPassword, hashSessionToken, signTicket, verifyPassword, verifyTicket, ACCOUNTS_SQL } from './index';

const SECRET = 'unit-test-ticket-secret-32-characters!!';
const PASSWORD = 'correct horse battery';

function setup(opts: { now?: () => number } = {}) {
  const store = createFileUserStore();
  return { store, auth: createAuthService({ store, ticketSecret: SECRET, ...opts }) };
}

describe('tickets', () => {
  const id = { userId: 'u1', displayName: 'Rowan', characterId: 'rowan', isGuest: true } as const;
  it('round-trips identity', () => {
    const { ticket, expiresAt } = signTicket(id, SECRET, 1_000_000);
    expect(expiresAt).toBe(1_060_000);
    expect(verifyTicket(ticket, SECRET, 1_030_000)).toMatchObject(id);
  });
  it('rejects expired, wrong-secret, tampered and malformed tickets', () => {
    const { ticket } = signTicket(id, SECRET, 1_000_000);
    expect(verifyTicket(ticket, SECRET, 1_060_000)).toBeNull();
    expect(verifyTicket(ticket, 'x'.repeat(40), 1_010_000)).toBeNull();
    const [h, p, s] = ticket.split('.') as [string, string, string];
    const evil = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), userId: 'u2' })).toString('base64url');
    expect(verifyTicket(`${h}.${evil}.${s}`, SECRET, 1_010_000)).toBeNull();
    for (const bad of ['', 'a.b', 'v2.a.b', `${h}.${p}.`]) expect(verifyTicket(bad, SECRET, 1_010_000)).toBeNull();
  });
});

describe('passwords and session tokens', () => {
  it('hashes with argon2id and verifies', async () => {
    const h = await hashPassword(PASSWORD);
    expect(h).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(h, PASSWORD)).toBe(true);
    expect(await verifyPassword(h, 'wrong')).toBe(false);
    expect(await verifyPassword('not a hash', PASSWORD)).toBe(false);
  });
  it('stores only a hash of the session token', () => {
    expect(hashSessionToken('abc')).toHaveLength(64);
    expect(hashSessionToken('abc')).not.toContain('abc');
  });
});

describe('auth service', () => {
  it('registers, resolves the session and rejects a duplicate email', async () => {
    const { auth } = setup();
    const r = await auth.register({ email: 'a@b.co', password: PASSWORD });
    if (!r.ok) throw new Error(r.message);
    expect(r.user).toMatchObject({ email: 'a@b.co', isGuest: false, displayName: 'a', characterId: 'rowan' });
    expect((await auth.resolve(r.token))?.user.id).toBe(r.user.id);
    expect(await auth.resolve('nope')).toBeNull();
    expect(await auth.register({ email: 'a@b.co', password: PASSWORD })).toMatchObject({ ok: false, code: 'email_taken' });
  });

  it('logs in with the right password only, and logout ends the session', async () => {
    const { auth } = setup();
    const reg = await auth.register({ email: 'a@b.co', password: PASSWORD });
    if (!reg.ok) throw new Error('register');
    expect(await auth.login({ email: 'a@b.co', password: 'wrong-password' })).toMatchObject({ ok: false, code: 'invalid_credentials' });
    expect(await auth.login({ email: 'nobody@b.co', password: PASSWORD })).toMatchObject({ ok: false, code: 'invalid_credentials' });
    const login = await auth.login({ email: 'a@b.co', password: PASSWORD });
    if (!login.ok) throw new Error('login');
    expect(login.user.id).toBe(reg.user.id);
    await auth.logout(login.token);
    expect(await auth.resolve(login.token)).toBeNull();
    expect(await auth.resolve(reg.token)).not.toBeNull();
  });

  it('creates a guest with a generated name and upgrades it in place keeping the user id', async () => {
    const { auth } = setup();
    const g = await auth.guest('1.2.3.4');
    if (!g.ok) throw new Error('guest');
    expect(g.user).toMatchObject({ isGuest: true, email: null });
    expect(g.user.displayName.length).toBeGreaterThan(0);
    expect(g.user.displayName.length).toBeLessThanOrEqual(24);
    const up = await auth.upgrade(g.user.id, { email: 'g@b.co', password: PASSWORD });
    if (!up.ok) throw new Error('upgrade');
    expect(up.user).toMatchObject({ id: g.user.id, isGuest: false, email: 'g@b.co', displayName: g.user.displayName });
    expect((await auth.resolve(g.token))?.user.id).toBe(g.user.id); // the guest session survives
    const login = await auth.login({ email: 'g@b.co', password: PASSWORD });
    expect(login.ok && login.user.id).toBe(g.user.id);
    expect(await auth.upgrade(g.user.id, { email: 'x@b.co', password: PASSWORD })).toMatchObject({ ok: false, code: 'not_guest' });
  });

  it('refuses to upgrade onto a taken email', async () => {
    const { auth } = setup();
    await auth.register({ email: 'a@b.co', password: PASSWORD });
    const g = await auth.guest('addr');
    if (!g.ok) throw new Error('guest');
    expect(await auth.upgrade(g.user.id, { email: 'a@b.co', password: PASSWORD })).toMatchObject({ ok: false, code: 'email_taken' });
  });

  it('updates the profile and issues tickets from the stored account, never from client input', async () => {
    const { auth } = setup();
    const g = await auth.guest('addr');
    if (!g.ok) throw new Error('guest');
    const patched = await auth.updateProfile(g.user.id, { displayName: 'Mira the Bold', characterId: 'mira' });
    expect(patched).toMatchObject({ ok: true, user: { displayName: 'Mira the Bold', characterId: 'mira' } });
    const t = await auth.issueTicket(g.user.id);
    if (!t.ok) throw new Error('ticket');
    expect(verifyTicket(t.ticket, SECRET)).toMatchObject({ userId: g.user.id, displayName: 'Mira the Bold', characterId: 'mira', isGuest: true });
    expect(await auth.issueTicket('ghost')).toMatchObject({ ok: false, code: 'unauthenticated' });
  });

  it('locks an account after 5 failed logins in 15 minutes and unlocks after the window', async () => {
    let t = 1_000_000;
    const { auth } = setup({ now: () => t });
    await auth.register({ email: 'a@b.co', password: PASSWORD });
    for (let i = 0; i < 5; i += 1) expect(await auth.login({ email: 'a@b.co', password: 'bad-password-1' })).toMatchObject({ code: 'invalid_credentials' });
    expect(await auth.login({ email: 'a@b.co', password: PASSWORD })).toMatchObject({ ok: false, code: 'rate_limited' });
    t += 15 * 60_000 + 1;
    expect(await auth.login({ email: 'a@b.co', password: PASSWORD })).toMatchObject({ ok: true });
  });

  it('allows 20 guest creations per address per hour', async () => {
    const { auth } = setup();
    for (let i = 0; i < 20; i += 1) expect((await auth.guest('9.9.9.9')).ok).toBe(true);
    expect(await auth.guest('9.9.9.9')).toMatchObject({ ok: false, code: 'rate_limited' });
    expect((await auth.guest('8.8.8.8')).ok).toBe(true);
  });

  it('expires sessions after 30 days and slides the expiry on use', async () => {
    let t = 1_000_000;
    const { auth } = setup({ now: () => t });
    const g = await auth.guest('a');
    if (!g.ok) throw new Error('guest');
    t += 2 * 86_400_000;
    expect(await auth.resolve(g.token)).toMatchObject({ refreshed: true });
    t += 29 * 86_400_000; // 31 days after creation, 29 after the slide
    expect(await auth.resolve(g.token)).not.toBeNull();
    t += 31 * 86_400_000;
    expect(await auth.resolve(g.token)).toBeNull();
  });
});

describe('file user store', () => {
  it('persists users and sessions across reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ashen-users-'));
    try {
      const a = createAuthService({ store: createFileUserStore(dir), ticketSecret: SECRET });
      const r = await a.register({ email: 'p@b.co', password: PASSWORD });
      if (!r.ok) throw new Error('register');
      const b = createAuthService({ store: createFileUserStore(dir), ticketSecret: SECRET });
      expect((await b.resolve(r.token))?.user.id).toBe(r.user.id);
      expect(await b.login({ email: 'p@b.co', password: PASSWORD })).toMatchObject({ ok: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('limiter and schema', () => {
  it('counts only recorded hits inside the window', () => {
    const l = createLimiter(2, 1000);
    l.hit('k', 0);
    l.hit('k', 10);
    expect(l.allowed('k', 20)).toBe(false);
    expect(l.allowed('k', 1005)).toBe(true);
    l.reset('k');
    expect(l.allowed('k', 20)).toBe(true);
  });
  it('keeps the embedded SQL identical to the migration file', () => {
    expect(readFileSync(new URL('../../../apps/game-server/sql/002_accounts.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(ACCOUNTS_SQL.replace(/\r\n/g, '\n'));
  });
});
