import { MeResponseSchema, type Satchel } from '@ashen/protocol';

/**
 * Browser client for GET /api/me (protocol satchel.ts): the account satchel the directory header shows.
 * Read only; the game server is the only writer. Failures are values and carry player-facing text.
 */

export type SatchelResult = { ok: true; satchel: Satchel } | { ok: false; message: string };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function createSatchelApi(fetchImpl: FetchLike = (input, init) => fetch(input, init)) {
  return {
    async me(): Promise<SatchelResult> {
      let res: Response;
      try {
        res = await fetchImpl('/api/me', { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
      } catch {
        return { ok: false, message: 'Could not reach the server.' };
      }
      if (res.status === 401) return { ok: false, message: 'Your sign-in has ended. Sign in again.' };
      if (!res.ok) return { ok: false, message: 'The satchel could not be loaded.' };
      let json: unknown = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      const parsed = MeResponseSchema.safeParse(json);
      return parsed.success ? { ok: true, satchel: parsed.data.satchel } : { ok: false, message: 'The satchel could not be loaded.' };
    },
  };
}

export const satchelApi = createSatchelApi();
