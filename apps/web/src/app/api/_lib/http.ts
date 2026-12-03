import { NextResponse } from 'next/server';
import type { ZodType } from 'zod';
import { AUTH_ERROR_STATUS, SESSION_COOKIE_NAME, WORLD_ERROR_STATUS, type AuthErrorBody, type AuthErrorCode, type WorldErrorBody, type WorldErrorCode } from '@ashen/protocol';
import { sessionCookieOptions } from './session';

export function errorResponse(code: AuthErrorCode, message: string): NextResponse<AuthErrorBody> {
  return NextResponse.json({ error: { code, message } }, { status: AUTH_ERROR_STATUS[code], headers: { 'cache-control': 'no-store' } });
}

export function worldErrorResponse(code: WorldErrorCode, message: string): NextResponse<WorldErrorBody> {
  return NextResponse.json({ error: { code, message } }, { status: WORLD_ERROR_STATUS[code], headers: { 'cache-control': 'no-store' } });
}

export function jsonResponse<T>(body: T, status = 200): NextResponse<T> {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'no-store' } });
}

export function withSessionCookie<R extends NextResponse>(req: Request, res: R, token: string): R {
  res.cookies.set(SESSION_COOKIE_NAME, token, sessionCookieOptions(req));
  return res;
}

export function clearSessionCookie<R extends NextResponse>(req: Request, res: R): R {
  res.cookies.set(SESSION_COOKIE_NAME, '', { ...sessionCookieOptions(req), maxAge: 0 });
  return res;
}

/** Parses a JSON body against a schema; returns the 400 response on failure. */
export async function readBody<T>(req: Request, schema: ZodType<T>): Promise<{ ok: true; value: T } | { ok: false; response: NextResponse<AuthErrorBody> }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    raw = undefined;
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data };
  const first = parsed.error.issues[0];
  return { ok: false, response: errorResponse('invalid_input', first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'invalid request body') };
}

/** Client address for per-address rate limits; the first X-Forwarded-For hop when behind a proxy. */
export function clientAddress(req: Request): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'unknown';
}

/** Wraps a handler so an unexpected throw becomes a 500 `internal` body instead of an HTML page. */
export function guarded<C = unknown>(handler: (req: Request, ctx: C) => Promise<Response>): (req: Request, ctx: C) => Promise<Response> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      console.error('auth route failed:', err instanceof Error ? err.message : err);
      return errorResponse('internal', 'something went wrong; try again');
    }
  };
}
