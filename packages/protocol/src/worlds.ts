import { z } from 'zod';
import { UserIdSchema, WorldIdSchema, IslandIdSchema } from '@ashen/game-core';
import { CharacterIdSchema } from '@ashen/game-data';
import { WorldSeedSchema } from '@ashen/worldgen';
import { AuthDisplayNameSchema } from './auth';
import { JoinCodeSchema } from './messages';

/**
 * World directory HTTP API (ADR 0005, 04 §14). Schemas only; the service and
 * stores live in `@ashen/accounts`. Every route needs the session cookie.
 *
 * Routes (apps/web/src/app/api/worlds, JSON bodies):
 *   POST /api/worlds               CreateWorldRequest -> 201 { world }       guests get 403 guest_forbidden
 *   GET  /api/worlds?tab=&cursor=&q=                  -> 200 { worlds, nextCursor }
 *   POST /api/worlds/lookup        LookupWorldRequest -> 200 { world }       private world by its 6-character code
 *   POST /api/worlds/:id/join      JoinWorldRequest   -> 200 { world, member }
 * Every error is `{ error: { code, message } }`; see WORLD_ERROR_STATUS.
 *
 * Listing: `all` is public worlds only (private ones never appear), ordered
 * open-with-a-free-slot first, then full, then newest first. `mine` is every
 * world the caller is a member of, most recently played first. `q` is a
 * case-insensitive substring match on the name. `cursor` is opaque: pass back
 * the previous `nextCursor`; null means the last page. Page size is
 * WORLD_PAGE_SIZE.
 *
 * Capacity: `maxPlayers` caps CONCURRENT players (online), not members.
 * "Full" is derived by the client as `online >= maxPlayers`. The join route's
 * slot check is advisory; the game server re-checks at hello and is the
 * authority (a member may always join their own world while a slot is free).
 *
 * Join order: authenticated, world exists (else world_not_found), not banned,
 * private world needs the right code unless the caller is already a member
 * (else bad_code), then member-or-free-slot (else world_full). The first join
 * fixes the character for that world; a later join with another characterId
 * keeps the stored one and returns it in `member`. The client must use
 * `member.characterId` as the character it shows; the game server reads the
 * character from the membership row, never from the ticket.
 *
 * Joining by code: the client holds only the code. It calls /lookup to get the
 * world (and so its id), then /:id/join with the same code. Lookup matches
 * private worlds only and is rate limited (it is a code oracle).
 *
 * Out of scope for M10: kick, ban and PATCH endpoints (P1); only the stored
 * ban flag and its check exist.
 */

export const WORLD_NAME_MAX = 40;
export const WORLD_PAGE_SIZE = 20;
export const MAX_PLAYERS_LIMIT = 4;

export const WorldNameSchema = z.string().trim().min(1).max(WORLD_NAME_MAX);
export const WorldVisibilitySchema = z.enum(['public', 'private']);
export type WorldVisibility = z.infer<typeof WorldVisibilitySchema>;
/** Stored status. "full" is derived from online/maxPlayers, never stored. */
export const WorldStatusSchema = z.enum(['open', 'aftermath']);
export type WorldStatus = z.infer<typeof WorldStatusSchema>;
export const MaxPlayersSchema = z.number().int().min(1).max(MAX_PLAYERS_LIMIT);

/** Objectives progress for the row; null until M15 populates `world_objectives`. */
export const ObjectivesSummarySchema = z.object({ completed: z.number().int().min(0), total: z.number().int().min(0) });
export type ObjectivesSummary = z.infer<typeof ObjectivesSummarySchema>;

export const CreateWorldRequestSchema = z.object({
  name: WorldNameSchema,
  maxPlayers: MaxPlayersSchema,
  visibility: WorldVisibilitySchema,
  /** Server picks a random seed when omitted. */
  seed: WorldSeedSchema.optional(),
});
export type CreateWorldRequest = z.infer<typeof CreateWorldRequestSchema>;

export const WorldTabSchema = z.enum(['all', 'mine']);
export type WorldTab = z.infer<typeof WorldTabSchema>;
/** Query string of GET /api/worlds (all strings on the wire; `tab` defaults to `all`). */
export const ListWorldsQuerySchema = z.object({
  tab: WorldTabSchema.default('all'),
  cursor: z.string().min(1).max(256).optional(),
  q: z.string().trim().max(WORLD_NAME_MAX).optional(),
});
export type ListWorldsQuery = z.infer<typeof ListWorldsQuerySchema>;

export const LookupWorldRequestSchema = z.object({ code: JoinCodeSchema });
export type LookupWorldRequest = z.infer<typeof LookupWorldRequestSchema>;

export const JoinWorldRequestSchema = z.object({ characterId: CharacterIdSchema, code: JoinCodeSchema.optional() });
export type JoinWorldRequest = z.infer<typeof JoinWorldRequestSchema>;

export const WorldRowSchema = z.object({
  id: WorldIdSchema,
  name: WorldNameSchema,
  ownerDisplayName: AuthDisplayNameSchema,
  maxPlayers: MaxPlayersSchema,
  /** Players connected now (from room_presence; 0 when the presence row is stale). */
  online: z.number().int().min(0),
  /** Accounts that have ever joined (banned ones excluded). */
  members: z.number().int().min(1),
  visibility: WorldVisibilitySchema,
  status: WorldStatusSchema,
  objectives: ObjectivesSummarySchema.nullable(),
  /** M13: islands in the world's archipelago plan (2 for worlds created before M13, else 3 to 5). Stored at creation as `worlds.island_count`. */
  /** Always set by the server; typed optional only so pre-M13 fixtures still compile (read it as `islandCount ?? 2`). */
  islandCount: z.number().int().min(2).max(5).optional(),
  createdAt: z.number().int().positive(),
  /** Caller-specific: present on `mine` rows and the create/join responses; absent on `all` rows and lookup. */
  checkpointIslandId: IslandIdSchema.optional(),
  lastPlayedAt: z.number().int().positive().nullable().optional(),
  characterId: CharacterIdSchema.optional(),
  /** Present only when the caller owns this private world. */
  code: JoinCodeSchema.optional(),
});
export type WorldRow = z.infer<typeof WorldRowSchema>;

export const WorldMemberSchema = z.object({
  worldId: WorldIdSchema,
  userId: UserIdSchema,
  /** Fixed by the first join. */
  characterId: CharacterIdSchema,
  joinedAt: z.number().int().positive(),
  lastPlayedAt: z.number().int().positive().nullable(),
});
export type WorldMember = z.infer<typeof WorldMemberSchema>;

export const CreateWorldResponseSchema = z.object({ world: WorldRowSchema });
export const LookupWorldResponseSchema = z.object({ world: WorldRowSchema });
export const ListWorldsResponseSchema = z.object({ worlds: z.array(WorldRowSchema), nextCursor: z.string().nullable() });
export const JoinWorldResponseSchema = z.object({ world: WorldRowSchema, member: WorldMemberSchema });
export type CreateWorldResponse = z.infer<typeof CreateWorldResponseSchema>;
export type LookupWorldResponse = z.infer<typeof LookupWorldResponseSchema>;
export type ListWorldsResponse = z.infer<typeof ListWorldsResponseSchema>;
export type JoinWorldResponse = z.infer<typeof JoinWorldResponseSchema>;

export const WorldErrorCodeSchema = z.enum([
  'invalid_input',
  'unauthenticated',
  'guest_forbidden',
  'world_not_found',
  'world_full',
  'banned',
  'bad_code',
  'rate_limited',
  'internal',
]);
export type WorldErrorCode = z.infer<typeof WorldErrorCodeSchema>;

export const WORLD_ERROR_STATUS: Record<WorldErrorCode, number> = {
  invalid_input: 400,
  unauthenticated: 401,
  guest_forbidden: 403,
  banned: 403,
  bad_code: 403,
  world_not_found: 404,
  world_full: 409,
  rate_limited: 429,
  internal: 500,
};

export const WorldErrorBodySchema = z.object({ error: z.object({ code: WorldErrorCodeSchema, message: z.string() }) });
export type WorldErrorBody = z.infer<typeof WorldErrorBodySchema>;
