import { describe, expect, it } from 'vitest';
import type { AuthResult } from '../lib/authApi';
import { ALREADY_CONNECTED_TEXT, isTerminalReconnectError, joinWithTicket, SIGNED_OUT_CODE } from './ticketJoin';

const ok = (ticket: string): AuthResult<{ ticket: string }> => ({ ok: true, value: { ticket } });
const fail = (status: number): AuthResult<{ ticket: string }> => ({ ok: false, code: status === 401 ? 'unauthenticated' : 'internal', message: 'no', status });
const serverError = (code: string): Error => Object.assign(new Error(code), { code });

describe('joinWithTicket', () => {
  it('sends a fresh ticket and returns the hello result', async () => {
    let n = 0;
    const r = await joinWithTicket(async () => ok(`t${(n += 1)}`), async (t) => `welcome:${t}`);
    expect(r).toBe('welcome:t1');
  });

  it('retries once with a new ticket after UNAUTHENTICATED', async () => {
    const used: string[] = [];
    let n = 0;
    const r = await joinWithTicket(
      async () => ok(`t${(n += 1)}`),
      async (t) => {
        used.push(t);
        if (t === 't1') throw serverError('UNAUTHENTICATED');
        return 'welcome';
      },
    );
    expect(r).toBe('welcome');
    expect(used).toEqual(['t1', 't2']);
  });

  it('gives up as signed out when the second ticket is also refused', async () => {
    let tickets = 0;
    await expect(
      joinWithTicket(
        async () => ok(`t${(tickets += 1)}`),
        async () => {
          throw serverError('UNAUTHENTICATED');
        },
      ),
    ).rejects.toMatchObject({ code: SIGNED_OUT_CODE });
    expect(tickets).toBe(2);
  });

  it('treats a 401 from /ticket as signed out without a hello', async () => {
    let hellos = 0;
    await expect(
      joinWithTicket(
        async () => fail(401),
        async () => {
          hellos += 1;
          return 'x';
        },
      ),
    ).rejects.toMatchObject({ code: SIGNED_OUT_CODE });
    expect(hellos).toBe(0);
  });

  it('reports other ticket failures without claiming sign-out', async () => {
    await expect(joinWithTicket(async () => fail(500), async () => 'x')).rejects.toMatchObject({ code: 'TICKET' });
  });

  it('does not retry ALREADY_CONNECTED and gives a clear message', async () => {
    let hellos = 0;
    await expect(
      joinWithTicket(
        async () => ok('t'),
        async () => {
          hellos += 1;
          throw serverError('ALREADY_CONNECTED');
        },
      ),
    ).rejects.toMatchObject({ code: 'ALREADY_CONNECTED', message: ALREADY_CONNECTED_TEXT });
    expect(hellos).toBe(1);
  });

  it('passes other errors through untouched', async () => {
    const err = serverError('WORLD_FULL');
    await expect(
      joinWithTicket(
        async () => ok('t'),
        async () => {
          throw err;
        },
      ),
    ).rejects.toBe(err);
  });
});

describe('isTerminalReconnectError', () => {
  it('stops auto-reconnect when this connection was replaced or the account is gone', () => {
    for (const code of ['SESSION_REPLACED', 'ALREADY_CONNECTED', 'UNAUTHENTICATED', SIGNED_OUT_CODE, 'RECONNECT_EXPIRED', 'WORLD_NOT_FOUND', 'PROTOCOL_MISMATCH']) expect(isTerminalReconnectError(code)).toBe(true);
  });
  it('keeps retrying on transient failures', () => {
    for (const code of ['SOCKET', 'CLOSED', 'TICKET', 'RATE_LIMITED']) expect(isTerminalReconnectError(code)).toBe(false);
  });
});
