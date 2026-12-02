import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuthService, SESSION_TTL_MS } from '@ashen/accounts';
import { SESSION_COOKIE_NAME, type AuthUser } from '@ashen/protocol';

/**
 * Cookie `Secure` follows the request scheme (https, or X-Forwarded-Proto: https behind a
 * proxy) so plain-http LAN access keeps a session. ASHEN_COOKIE_SECURE=true|false overrides.
 */
export function isSecureRequest(req: Request, env: NodeJS.ProcessEnv = process.env): boolean {
  const override = env.ASHEN_COOKIE_SECURE?.trim().toLowerCase();
  if (override === 'true') return true;
  if (override === 'false') return false;
  const forwarded = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === 'https';
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Options for the session cookie (set and cleared by the auth route handlers). */
export function sessionCookieOptions(req: Request) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isSecureRequest(req),
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

async function userForToken(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  return (await (await getAuthService()).resolve(token))?.user ?? null;
}

/** Current user from the session cookie, for server components and layouts. Null when signed out. */
export async function getSessionUser(): Promise<AuthUser | null> {
  return userForToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
}

/** Like getSessionUser but redirects to the sign-in page (`/`) when signed out. */
export async function requireSessionUser(): Promise<AuthUser> {
  const user = await getSessionUser();
  if (!user) redirect('/');
  return user;
}

export function sessionTokenFromRequest(req: Request): string | undefined {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE_NAME) return rest.join('=');
  }
  return undefined;
}

/** Current user for route handlers. */
export async function sessionUserFromRequest(req: Request): Promise<AuthUser | null> {
  return userForToken(sessionTokenFromRequest(req));
}
