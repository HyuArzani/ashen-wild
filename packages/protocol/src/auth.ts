import { z } from 'zod';
import { UserIdSchema } from '@ashen/game-core';
import { CharacterIdSchema } from '@ashen/game-data';

/**
 * HTTP auth API and ticket contract (ADR 0005, 04 §13). Schemas only: the
 * signing, hashing and storage code lives in the server-only package
 * `@ashen/accounts`. The browser imports these to validate requests it sends
 * and responses it receives.
 *
 * Routes (all under apps/web/src/app/api/auth, JSON bodies):
 *   POST  /api/auth/register  RegisterRequest  -> 201 { user }   sets session cookie
 *   POST  /api/auth/login     LoginRequest     -> 200 { user }   sets session cookie
 *   POST  /api/auth/guest     GuestRequest     -> 201 { user }   sets session cookie
 *   POST  /api/auth/upgrade   UpgradeRequest   -> 200 { user }   guest session required, same user id
 *   POST  /api/auth/logout                     -> 204            clears cookie, always succeeds
 *   GET   /api/auth/me                         -> 200 { user } | 401
 *   PATCH /api/auth/me        ProfilePatch     -> 200 { user }
 *   POST  /api/auth/ticket                     -> 200 { ticket, expiresAt }
 * Every error is `{ error: { code, message } }`; see AUTH_ERROR_STATUS.
 */

export const SESSION_COOKIE_NAME = 'ashen_session';
/** Sliding session lifetime (04 §13). */
export const SESSION_TTL_DAYS = 30;
export const TICKET_TTL_SECONDS = 60;

export const EmailSchema = z.string().trim().toLowerCase().max(254).email();
export const PasswordSchema = z.string().min(10, 'password must be at least 10 characters').max(128);
/** Same bounds as the in-game name (messages.ts DisplayNameSchema). */
export const AuthDisplayNameSchema = z.string().trim().min(1).max(24);

export const AuthUserSchema = z.object({
  id: UserIdSchema,
  displayName: AuthDisplayNameSchema,
  characterId: CharacterIdSchema,
  isGuest: z.boolean(),
  /** null for guests. */
  email: z.string().nullable(),
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const RegisterRequestSchema = z.object({ email: EmailSchema, password: PasswordSchema, displayName: AuthDisplayNameSchema.optional() });
export const LoginRequestSchema = z.object({ email: EmailSchema, password: z.string().min(1).max(128) });
export const GuestRequestSchema = z.object({});
export const UpgradeRequestSchema = z.object({ email: EmailSchema, password: PasswordSchema });
export const ProfilePatchSchema = z
  .object({ displayName: AuthDisplayNameSchema.optional(), characterId: CharacterIdSchema.optional() })
  .refine((p) => p.displayName !== undefined || p.characterId !== undefined, 'nothing to update');
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
export type LoginRequest = z.infer<typeof LoginRequestSchema>;
export type GuestRequest = z.infer<typeof GuestRequestSchema>;
export type UpgradeRequest = z.infer<typeof UpgradeRequestSchema>;
export type ProfilePatch = z.infer<typeof ProfilePatchSchema>;

/** Body of every 200/201 that returns the user: register, login, guest, upgrade, me. */
export const AuthUserResponseSchema = z.object({ user: AuthUserSchema });
export type AuthUserResponse = z.infer<typeof AuthUserResponseSchema>;

export const TicketResponseSchema = z.object({ ticket: z.string().min(1).max(1024), expiresAt: z.number().int().positive() });
export type TicketResponse = z.infer<typeof TicketResponseSchema>;

export const AuthErrorCodeSchema = z.enum([
  'invalid_input',
  'email_taken',
  'invalid_credentials',
  'unauthenticated',
  'not_guest',
  'rate_limited',
  'internal',
]);
export type AuthErrorCode = z.infer<typeof AuthErrorCodeSchema>;

/** HTTP status each code is returned with. */
export const AUTH_ERROR_STATUS: Record<AuthErrorCode, number> = {
  invalid_input: 400,
  invalid_credentials: 401,
  unauthenticated: 401,
  not_guest: 403,
  email_taken: 409,
  rate_limited: 429,
  internal: 500,
};

export const AuthErrorBodySchema = z.object({ error: z.object({ code: AuthErrorCodeSchema, message: z.string() }) });
export type AuthErrorBody = z.infer<typeof AuthErrorBodySchema>;

/**
 * Ticket (04 §13): `v1.<payload>.<signature>` where payload is
 * base64url(JSON of TicketPayload) and signature is
 * base64url(HMAC-SHA256(secret, "v1." + payload)). The game server derives
 * identity only from a verified, unexpired ticket. Times are epoch ms.
 */
export const TICKET_PREFIX = 'v1';
export const TicketPayloadSchema = z.object({
  userId: UserIdSchema,
  displayName: AuthDisplayNameSchema,
  characterId: CharacterIdSchema,
  isGuest: z.boolean(),
  iat: z.number().int().positive(),
  exp: z.number().int().positive(),
});
export type TicketPayload = z.infer<typeof TicketPayloadSchema>;
export const TicketSchema = z.string().min(1).max(1024);
