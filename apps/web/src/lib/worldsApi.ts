import {
  CreateWorldResponseSchema,
  JoinWorldResponseSchema,
  ListWorldsResponseSchema,
  LookupWorldResponseSchema,
  WorldErrorBodySchema,
  type CreateWorldRequest,
  type JoinWorldRequest,
  type ListWorldsResponse,
  type JoinWorldResponse,
  type WorldErrorCode,
  type WorldRow,
  type WorldTab,
} from '@ashen/protocol';
import { describeWorldError, type WorldFailureCode } from './directory';

/**
 * Browser client for the /api/worlds routes (protocol worlds.ts). The session
 * cookie rides along; the client never sends an identity. Failures are values,
 * never thrown, and carry player-facing text.
 */

export type WorldsResult<T> = { ok: true; value: T } | { ok: false; code: WorldFailureCode; message: string; status: number };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const STATUS_FALLBACK: Record<number, WorldErrorCode> = { 400: 'invalid_input', 401: 'unauthenticated', 403: 'guest_forbidden', 404: 'world_not_found', 409: 'world_full', 429: 'rate_limited' };

async function request<T>(fetchImpl: FetchLike, path: string, init: { method: string; body?: unknown }, parse: (json: unknown) => T | null, context?: WorldErrorContext): Promise<WorldsResult<T>> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/worlds${path}`, {
      method: init.method,
      credentials: 'same-origin',
      headers: init.body === undefined ? undefined : { 'content-type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return { ok: false, code: 'network', message: describeWorldError('network', context), status: 0 };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (res.ok) {
    const value = parse(json);
    if (value === null) return { ok: false, code: 'bad_response', message: describeWorldError('bad_response', context), status: res.status };
    return { ok: true, value };
  }
  const body = WorldErrorBodySchema.safeParse(json);
  const code: WorldErrorCode = body.success ? body.data.error.code : (STATUS_FALLBACK[res.status] ?? 'internal');
  return { ok: false, code, message: describeWorldError(code, context), status: res.status };
}

export interface WorldErrorContext {
  /** Row the call was about; lets "world full" say how many players are online. */
  world?: Pick<WorldRow, 'online' | 'maxPlayers'>;
  /** The call was a lookup by code: a 404 means the code matched nothing. */
  lookup?: boolean;
}

export interface ListQuery {
  tab: WorldTab;
  q?: string;
  cursor?: string | null;
}

export function listQueryString(query: ListQuery): string {
  const params = new URLSearchParams({ tab: query.tab });
  const q = query.q?.trim();
  if (q) params.set('q', q);
  if (query.cursor) params.set('cursor', query.cursor);
  return `?${params.toString()}`;
}

export function createWorldsApi(fetchImpl: FetchLike = (input, init) => fetch(input, init)) {
  return {
    list: (query: ListQuery): Promise<WorldsResult<ListWorldsResponse>> =>
      request(fetchImpl, listQueryString(query), { method: 'GET' }, (json) => {
        const r = ListWorldsResponseSchema.safeParse(json);
        return r.success ? r.data : null;
      }),
    create: (body: CreateWorldRequest): Promise<WorldsResult<WorldRow>> =>
      request(fetchImpl, '', { method: 'POST', body }, (json) => {
        const r = CreateWorldResponseSchema.safeParse(json);
        return r.success ? r.data.world : null;
      }),
    lookup: (code: string): Promise<WorldsResult<WorldRow>> =>
      request(fetchImpl, '/lookup', { method: 'POST', body: { code } }, (json) => {
        const r = LookupWorldResponseSchema.safeParse(json);
        return r.success ? r.data.world : null;
      }, { lookup: true }),
    join: (worldId: string, body: JoinWorldRequest, world?: WorldErrorContext['world']): Promise<WorldsResult<JoinWorldResponse>> =>
      request(fetchImpl, `/${encodeURIComponent(worldId)}/join`, { method: 'POST', body }, (json) => {
        const r = JoinWorldResponseSchema.safeParse(json);
        return r.success ? r.data : null;
      }, { world }),
  };
}

export const worldsApi = createWorldsApi();
export type WorldsApi = ReturnType<typeof createWorldsApi>;
