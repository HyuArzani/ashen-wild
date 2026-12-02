import type { AuthResult } from '../lib/authApi';

/**
 * Ticketed hello (04 §13): every create/code hello carries a fresh ticket. A
 * server UNAUTHENTICATED gets exactly one retry with another fresh ticket; a
 * ticket request that itself fails with 401 means the session is gone.
 */

export const SIGNED_OUT_CODE = 'SIGNED_OUT';

export class JoinError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'JoinError';
  }
}

export const ALREADY_CONNECTED_TEXT = 'This account is already in this room, probably in another tab or on another device. Close that one, then try again.';
const SIGNED_OUT_TEXT = 'Your sign-in has ended. Sign in again to continue.';

export async function joinWithTicket<T>(
  getTicket: () => Promise<AuthResult<{ ticket: string }>>,
  hello: (ticket: string) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const t = await getTicket();
    if (!t.ok) {
      if (t.status === 401) throw new JoinError(SIGNED_OUT_CODE, SIGNED_OUT_TEXT);
      throw new JoinError('TICKET', t.message);
    }
    try {
      return await hello(t.value.ticket);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? (err as { code: unknown }).code : null;
      if (code === 'UNAUTHENTICATED') {
        if (attempt === 0) continue;
        throw new JoinError(SIGNED_OUT_CODE, SIGNED_OUT_TEXT);
      }
      if (code === 'ALREADY_CONNECTED') throw new JoinError('ALREADY_CONNECTED', ALREADY_CONNECTED_TEXT);
      throw err;
    }
  }
}
