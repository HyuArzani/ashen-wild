import { SESSION_TTL_DAYS, type AuthErrorCode, type AuthUser, type ProfilePatch, type RegisterRequest, type TicketResponse, type LoginRequest, type UpgradeRequest } from '@ashen/protocol';
import type { CharacterId } from '@ashen/game-data';
import { hashPassword, hashSessionToken, newSessionToken, verifyPassword } from './crypto';
import { createLimiter, type Limiter } from './limiter';
import { EmailTakenError, type UserRecord, type UserStore } from './store';
import { signTicket } from './ticket';

export type AuthResult<T> = ({ ok: true } & T) | { ok: false; code: AuthErrorCode; message: string };
export type SessionResult = AuthResult<{ user: AuthUser; token: string }>;

export const SESSION_TTL_MS = SESSION_TTL_DAYS * 86_400_000;
const SLIDE_AFTER_MS = 86_400_000;
const DEFAULT_CHARACTER: CharacterId = 'rowan';

export interface AuthServiceOptions {
  store: UserStore;
  ticketSecret: string;
  now?: () => number;
  /** 04 §13: 5 failed logins per account per 15 min. */
  loginFailures?: Limiter;
  /** 04 §13: 20 guest creations per address per hour. */
  guestCreations?: Limiter;
}

export const toAuthUser = (u: UserRecord): AuthUser => ({ id: u.id, displayName: u.displayName, characterId: u.characterId, isGuest: u.isGuest, email: u.email });

const fail = (code: AuthErrorCode, message: string): { ok: false; code: AuthErrorCode; message: string } => ({ ok: false, code, message });

const ADJECTIVES = ['Ashen', 'Quiet', 'Brave', 'Swift', 'Hollow', 'Ember', 'Misty', 'Lone'];
const NOUNS = ['Wanderer', 'Forager', 'Scout', 'Drifter', 'Warden', 'Tinker', 'Ranger', 'Pilgrim'];
function guestName(): string {
  const pick = <T,>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;
  return `${pick(ADJECTIVES)} ${pick(NOUNS)} ${Math.floor(1000 + Math.random() * 9000)}`;
}

export function createAuthService(opts: AuthServiceOptions) {
  const { store, ticketSecret } = opts;
  const now = opts.now ?? Date.now;
  const loginFailures = opts.loginFailures ?? createLimiter(5, 15 * 60_000);
  const guestCreations = opts.guestCreations ?? createLimiter(20, 60 * 60_000);
  // verified against when the email is unknown so response time does not reveal registered emails
  let dummyHash: Promise<string> | undefined;

  async function openSession(user: UserRecord): Promise<{ ok: true; user: AuthUser; token: string }> {
    const token = newSessionToken();
    await store.createSession(user.id, hashSessionToken(token), now() + SESSION_TTL_MS);
    return { ok: true, user: toAuthUser(user), token };
  }

  return {
    async register(input: RegisterRequest): Promise<SessionResult> {
      const displayName = input.displayName ?? (input.email.split('@')[0] as string).slice(0, 24);
      try {
        const user = await store.createUser({ email: input.email, passwordHash: await hashPassword(input.password), displayName, characterId: DEFAULT_CHARACTER, isGuest: false });
        return await openSession(user);
      } catch (err) {
        if (err instanceof EmailTakenError) return fail('email_taken', 'that email is already registered');
        throw err;
      }
    },

    async login(input: LoginRequest): Promise<SessionResult> {
      if (!loginFailures.allowed(input.email, now())) return fail('rate_limited', 'too many failed sign-ins; try again in 15 minutes');
      const user = await store.findByEmail(input.email);
      dummyHash ??= hashPassword('ashen-dummy-password');
      const good = user?.passwordHash ? await verifyPassword(user.passwordHash, input.password) : (await verifyPassword(await dummyHash, input.password), false);
      if (!user || !good) {
        loginFailures.hit(input.email, now());
        return fail('invalid_credentials', 'email or password is incorrect');
      }
      loginFailures.reset(input.email);
      return openSession(user);
    },

    async guest(address: string): Promise<SessionResult> {
      if (!guestCreations.allowed(address, now())) return fail('rate_limited', 'too many guest accounts from this address; try again later');
      guestCreations.hit(address, now());
      const user = await store.createUser({ email: null, passwordHash: null, displayName: guestName(), characterId: DEFAULT_CHARACTER, isGuest: true });
      return openSession(user);
    },

    /** Same user id, so memberships, satchel and saves stay attached. */
    async upgrade(userId: string, input: UpgradeRequest): Promise<AuthResult<{ user: AuthUser }>> {
      const current = await store.findById(userId);
      if (!current) return fail('unauthenticated', 'sign in first');
      if (!current.isGuest) return fail('not_guest', 'only guest accounts can be upgraded');
      try {
        const user = await store.upgradeGuest(userId, input.email, await hashPassword(input.password));
        return user ? { ok: true, user: toAuthUser(user) } : fail('not_guest', 'only guest accounts can be upgraded');
      } catch (err) {
        if (err instanceof EmailTakenError) return fail('email_taken', 'that email is already registered');
        throw err;
      }
    },

    async logout(token: string): Promise<void> {
      await store.deleteSession(hashSessionToken(token));
    },

    /** Resolves a cookie token and slides the 30-day expiry (at most once a day). `refreshed` tells a route to re-issue the cookie. */
    async resolve(token: string): Promise<{ user: AuthUser; refreshed: boolean } | null> {
      const hash = hashSessionToken(token);
      const found = await store.findSession(hash, now());
      if (!found) return null;
      const remaining = found.expiresAt - now();
      const refreshed = remaining < SESSION_TTL_MS - SLIDE_AFTER_MS;
      if (refreshed) await store.extendSession(hash, now() + SESSION_TTL_MS);
      return { user: toAuthUser(found.user), refreshed };
    },

    async updateProfile(userId: string, patch: ProfilePatch): Promise<AuthResult<{ user: AuthUser }>> {
      const user = await store.updateProfile(userId, patch);
      return user ? { ok: true, user: toAuthUser(user) } : fail('unauthenticated', 'sign in first');
    },

    /** Identity in the ticket is read from the account row, never from the client. */
    async issueTicket(userId: string): Promise<AuthResult<TicketResponse>> {
      const u = await store.findById(userId);
      if (!u) return fail('unauthenticated', 'sign in first');
      const { ticket, expiresAt } = signTicket({ userId: u.id, displayName: u.displayName, characterId: u.characterId, isGuest: u.isGuest }, ticketSecret, now());
      return { ok: true, ticket, expiresAt };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
