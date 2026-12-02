import { createHmac, timingSafeEqual } from 'node:crypto';
import { TICKET_PREFIX, TICKET_TTL_SECONDS, TicketPayloadSchema, type TicketPayload } from '@ashen/protocol';

/** Ticket format is documented in @ashen/protocol auth.ts. */
export type TicketIdentity = Omit<TicketPayload, 'iat' | 'exp'>;

const b64 = (buf: Buffer | string): string => Buffer.from(buf).toString('base64url');
const mac = (secret: string, body: string): Buffer => createHmac('sha256', secret).update(`${TICKET_PREFIX}.${body}`).digest();

export function signTicket(identity: TicketIdentity, secret: string, now: number = Date.now()): { ticket: string; expiresAt: number } {
  const exp = now + TICKET_TTL_SECONDS * 1000;
  const payload: TicketPayload = { ...identity, iat: now, exp };
  const body = b64(JSON.stringify(payload));
  return { ticket: `${TICKET_PREFIX}.${body}.${b64(mac(secret, body))}`, expiresAt: exp };
}

/** Returns the payload of a well-formed, correctly signed, unexpired ticket, else null. */
export function verifyTicket(ticket: string, secret: string, now: number = Date.now()): TicketPayload | null {
  const parts = ticket.split('.');
  if (parts.length !== 3 || parts[0] !== TICKET_PREFIX) return null;
  const [, body, sig] = parts as [string, string, string];
  const given = Buffer.from(sig, 'base64url');
  const expected = mac(secret, body);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = TicketPayloadSchema.safeParse(json);
  if (!parsed.success || parsed.data.exp <= now || parsed.data.iat > now + 5000) return null;
  return parsed.data;
}

const DEV_SECRET = 'ashen-dev-ticket-secret-do-not-use-in-production';
let warned = false;

/** ASHEN_TICKET_SECRET (>= 32 chars) is required in production; development falls back to a fixed secret. */
export function ticketSecretFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.ASHEN_TICKET_SECRET?.trim();
  if (secret && secret.length >= 32) return secret;
  if (env.NODE_ENV === 'production') throw new Error('ASHEN_TICKET_SECRET must be set to at least 32 characters in production');
  if (!warned) {
    warned = true;
    console.warn('ASHEN_TICKET_SECRET not set: using the insecure development secret');
  }
  return DEV_SECRET;
}
