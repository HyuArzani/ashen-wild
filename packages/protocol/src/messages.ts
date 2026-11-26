import { z } from 'zod';
import { PlayerIdSchema, UserIdSchema } from '@ashen/game-core';
import { CharacterIdSchema, IslandTemplateIdSchema } from '@ashen/game-data';
import { WorldSeedSchema } from '@ashen/worldgen';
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
 * Prototype auth (ADR 0002): the browser mints a stable anonymous `userId`
 * and the server binds a reconnect token to it. Creating a room generates a
 * join code; joining by code with a userId the room already knows resumes
 * that player's slot instead of adding a new one.
 */
export const JoinRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('create'), userId: UserIdSchema, displayName: DisplayNameSchema, characterId: CharacterIdSchema, seed: WorldSeedSchema, templateId: IslandTemplateIdSchema }),
  z.object({ kind: z.literal('code'), userId: UserIdSchema, code: JoinCodeSchema, displayName: DisplayNameSchema, characterId: CharacterIdSchema }),
  z.object({ kind: z.literal('reconnect'), token: z.string().min(16).max(256) }),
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
  'INVALID_JOIN_CODE',
  'RECONNECT_EXPIRED',
  'RATE_LIMITED',
  'INTERNAL',
]);
export type ServerErrorCode = z.infer<typeof ServerErrorCodeSchema>;

export const ServerMessageSchema = z.discriminatedUnion('type', [
  z.object({
    ...versioned,
    type: z.literal('server:welcome'),
    playerId: PlayerIdSchema,
    joinCode: JoinCodeSchema,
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
