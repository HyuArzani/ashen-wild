import { z } from 'zod';
import { PlayerIdSchema, WorldIdSchema } from '@ashen/game-core';
import { IslandTemplateIdSchema } from '@ashen/game-data';
import { WorldSeedSchema } from '@ashen/worldgen';
import { TicketSchema } from './auth';
import { CommandRejectReasonSchema, PlayerCommandSchema } from './commands';
import { DeltaSnapshotSchema, IslandSnapshotSchema, WorldEventSchema, WorldRefSchema } from './events';

/**
 * Top-level WebSocket messages. Every message carries `v` so a mismatched
 * client is rejected before any payload is interpreted.
 */

const versioned = { v: z.number().int().positive() };

/** Short join codes are uppercase alphanumerics without ambiguous glyphs (0/O, 1/I). */
export const JoinCodeSchema = z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/, 'join code must be 6 unambiguous characters');
export type JoinCode = z.infer<typeof JoinCodeSchema>;

export const DisplayNameSchema = z.string().trim().min(1).max(24);

/**
 * Join request (ADR 0005, 04 §13). `create` and `code` carry a signed ticket
 * from POST /api/auth/ticket; the server derives userId, displayName and
 * characterId from it and ignores anything else. Protocol 3 migration: 2.x
 * clients sent `userId`, `displayName` and `characterId` in the join; those
 * fields are gone and unknown keys are stripped. `reconnect` keeps its token
 * and `reconnect` also carries a ticket whose userId must own the token's slot.
 */
export const JoinRequestSchema = z.discriminatedUnion('kind', [
  /** Protocol 4: join a directory world by id. The caller must have joined it over HTTP first (membership, ban, cap re-checked here). */
  z.object({ kind: z.literal('world'), ticket: TicketSchema, worldId: WorldIdSchema }),
  z.object({ kind: z.literal('create'), ticket: TicketSchema, seed: WorldSeedSchema, templateId: IslandTemplateIdSchema }),
  z.object({ kind: z.literal('code'), ticket: TicketSchema, code: JoinCodeSchema }),
  z.object({ kind: z.literal('reconnect'), token: z.string().min(16).max(256), ticket: TicketSchema }),
]);
export type JoinRequest = z.infer<typeof JoinRequestSchema>;

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({ ...versioned, type: z.literal('client:hello'), protocolVersion: z.number().int().positive(), join: JoinRequestSchema }),
  z.object({ ...versioned, type: z.literal('client:command'), command: PlayerCommandSchema }),
  z.object({ ...versioned, type: z.literal('client:ping'), sentAt: z.number().int().min(0) }),
  z.object({ ...versioned, type: z.literal('client:leave') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

export const ServerErrorCodeSchema = z.enum([
  'PROTOCOL_MISMATCH',
  'INVALID_MESSAGE',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  /** Protocol 4 (world joins): the directory has no such world. */
  'WORLD_NOT_FOUND',
  /** The account has no membership row; join over HTTP first. */
  'NOT_A_MEMBER',
  'BANNED',
  /** Every slot is taken by another online player (authoritative check). */
  'WORLD_FULL',
  'INVALID_JOIN_CODE',
  'RECONNECT_EXPIRED',
  /** Ticket missing, malformed, badly signed or expired. */
  'UNAUTHENTICATED',
  /** This account already occupies a slot in the room. */
  'ALREADY_CONNECTED',
  /** Sent to a live connection that another connection of the same account just replaced. */
  'SESSION_REPLACED',
  'RATE_LIMITED',
  'INTERNAL',
]);
export type ServerErrorCode = z.infer<typeof ServerErrorCodeSchema>;

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    ...versioned,
    type: z.literal('server:welcome'),
    playerId: PlayerIdSchema,
    /** The world's 6-character code; null for public worlds. */
    joinCode: JoinCodeSchema.nullable(),
    reconnectToken: z.string().min(16).max(256),
    world: WorldRefSchema,
    snapshot: IslandSnapshotSchema,
    serverTickHz: z.number().int().positive(),
    snapshotHz: z.number().int().positive(),
  }),
  z.object({ ...versioned, type: z.literal('server:error'), code: ServerErrorCodeSchema, message: z.string(), fatal: z.boolean() }),
  z.object({
    ...versioned,
    type: z.literal('server:ack'),
    sequence: z.number().int().min(0),
    result: z.discriminatedUnion('status', [
      z.object({ status: z.literal('applied') }),
      z.object({ status: z.literal('rejected'), reason: CommandRejectReasonSchema }),
    ]),
  }),
  z.object({ ...versioned, type: z.literal('server:delta'), delta: DeltaSnapshotSchema }),
  z.object({ ...versioned, type: z.literal('server:snapshot'), snapshot: IslandSnapshotSchema }),
  z.object({ ...versioned, type: z.literal('server:event'), tick: z.number().int().min(0), islandId: z.string(), event: WorldEventSchema }),
  z.object({ ...versioned, type: z.literal('server:pong'), sentAt: z.number().int().min(0), serverTime: z.number().int().min(0) }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseWith<T>(schema: z.ZodType<T>, raw: unknown): ParseResult<T> {
  const result = schema.safeParse(raw);
  if (result.success) return { ok: true, value: result.data };
  const first = result.error.issues[0];
  return { ok: false, error: first ? `${first.path.join('.') || '<root>'}: ${first.message}` : 'invalid message' };
}

/** Parse untrusted JSON from a client. Never throws. */
export function parseClientMessage(raw: unknown): ParseResult<ClientMessage> {
  return parseWith(ClientMessageSchema, raw);
}

/** Parse a message from the server (clients should still validate). Never throws. */
export function parseServerMessage(raw: unknown): ParseResult<ServerMessage> {
  return parseWith(ServerMessageSchema, raw);
}
