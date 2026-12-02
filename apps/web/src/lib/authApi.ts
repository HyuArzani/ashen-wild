import {
  AuthErrorBodySchema,
  AuthUserResponseSchema,
  TicketResponseSchema,
  type AuthErrorCode,
  type AuthUser,
  type ProfilePatch,
} from '@ashen/protocol';

/**
 * Browser client for the /api/auth routes (ADR 0005, protocol auth.ts). The
 * session cookie is httpOnly and never read here; every call sends it with
 * `credentials: 'same-origin'`. The client never mints or sends an identity.
 */

/** `network` is a failed fetch (offline, server down); `bad_response` is a reply that is not the contract. */
export type AuthFailureCode = AuthErrorCode | 'network' | 'bad_response';

export type AuthResult<T> = { ok: true; value: T } | { ok: false; code: AuthFailureCode; message: string; status: number };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const STATUS_FALLBACK: Record<number, AuthErrorCode> = { 400: 'invalid_input', 401: 'unauthenticated', 403: 'not_guest', 409: 'email_taken', 429: 'rate_limited' };

/** Readable sentence for a server validation message such as "email: Invalid email address". */
function validationText(serverMessage: string | undefined): string {
  const field = serverMessage?.split(':')[0]?.trim();
  switch (field) {
    case 'email':
      return 'Enter a valid email address.';
    case 'password':
      return 'Password needs at least 10 characters (128 at most).';
    case 'displayName':
      return 'Display name needs 1 to 24 characters.';
    default:
      return 'Check the form and try again.';
  }
}

/** Player-facing text for every failure. Status is carried by the words, never by colour alone. `route` is the /api/auth path the call used. */
export function describeAuthError(code: AuthFailureCode, serverMessage?: string, route?: string): string {
  switch (code) {
    case 'invalid_credentials':
      return 'That email and password do not match an account. Check both and try again.';
    case 'email_taken':
      return 'An account with that email already exists. Sign in instead.';
    case 'invalid_input':
      // the sign-in form only needs the password to be present
      return route === 'login' && serverMessage?.startsWith('password') ? 'Enter your password.' : validationText(serverMessage);
    case 'rate_limited':
      if (route === 'login') return 'Too many failed sign-ins. After 5 wrong passwords an account is locked for 15 minutes. Try again later.';
      if (route === 'guest') return 'Too many guest accounts were started from this network. Try again in about an hour, or sign in.';
      return 'Too many attempts. Try again later.';
    case 'unauthenticated':
      return 'Your session has ended. Sign in again.';
    case 'not_guest':
      return 'This account is already registered.';
    case 'network':
      return 'Could not reach the server. Check your connection and try again.';
    case 'internal':
    case 'bad_response':
      return 'Something went wrong on our side. Try again in a moment.';
  }
}

async function request<T>(
  fetchImpl: FetchLike,
  path: string,
  init: { method: string; body?: unknown },
  parse: (json: unknown) => T | null,
): Promise<AuthResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/auth/${path}`, {
      method: init.method,
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return { ok: false, code: 'network', message: describeAuthError('network', undefined, path), status: 0 };
  }
  let json: unknown = null;
  if (res.status !== 204) {
    try {
      json = await res.json();
    } catch {
      json = null;
    }
  }
  if (res.ok) {
    const value = parse(json);
    if (value === null) return { ok: false, code: 'bad_response', message: describeAuthError('bad_response', undefined, path), status: res.status };
    return { ok: true, value };
  }
  const body = AuthErrorBodySchema.safeParse(json);
  const code: AuthErrorCode = body.success ? body.data.error.code : (STATUS_FALLBACK[res.status] ?? 'internal');
  return { ok: false, code, message: describeAuthError(code, body.success ? body.data.error.message : undefined, path), status: res.status };
}

const parseUser = (json: unknown): AuthUser | null => {
  const r = AuthUserResponseSchema.safeParse(json);
  return r.success ? r.data.user : null;
};

export function createAuthApi(fetchImpl: FetchLike = (input, init) => fetch(input, init)) {
  return {
    register: (email: string, password: string, displayName?: string) =>
      request(fetchImpl, 'register', { method: 'POST', body: { email, password, ...(displayName ? { displayName } : {}) } }, parseUser),
    login: (email: string, password: string) => request(fetchImpl, 'login', { method: 'POST', body: { email, password } }, parseUser),
    guest: () => request(fetchImpl, 'guest', { method: 'POST', body: {} }, parseUser),
    upgrade: (email: string, password: string) => request(fetchImpl, 'upgrade', { method: 'POST', body: { email, password } }, parseUser),
    logout: () => request(fetchImpl, 'logout', { method: 'POST' }, () => true as const),
    me: () => request(fetchImpl, 'me', { method: 'GET' }, parseUser),
    patchMe: (patch: ProfilePatch) => request(fetchImpl, 'me', { method: 'PATCH', body: patch }, parseUser),
    /** A fresh 60 s ticket; fetch one per create/code hello. */
    ticket: () =>
      request(fetchImpl, 'ticket', { method: 'POST' }, (json) => {
        const r = TicketResponseSchema.safeParse(json);
        return r.success ? r.data : null;
      }),
  };
}

export const authApi = createAuthApi();
export type AuthApi = ReturnType<typeof createAuthApi>;
