import { randomInt } from 'node:crypto';
import {
  WORLD_PAGE_SIZE,
  SAVE_SCHEMA_VERSION,
  type AuthUser,
  type CreateWorldRequest,
  type JoinWorldRequest,
  type ListWorldsQuery,
  type ListWorldsResponse,
  type LookupWorldRequest,
  type WorldErrorCode,
  type WorldMember,
  type WorldRow,
} from '@ashen/protocol';
import { GENERATOR_VERSION, islandCountFor } from '@ashen/worldgen';
import { WorldCodeTakenError, type DirectoryEntry, type DirectoryStore, type MemberRecord } from './directory-store';
import { createLimiter, type Limiter } from './limiter';
import type { UserStore } from './store';

/**
 * World directory service (04 §14, ADR 0005): creates worlds, lists them,
 * resolves codes and records membership. The join cap check here is advisory;
 * the game server re-checks at hello.
 */

export type DirectoryResult<T> = ({ ok: true } & T) | { ok: false; code: WorldErrorCode; message: string };

const fail = (code: WorldErrorCode, message: string): { ok: false; code: WorldErrorCode; message: string } => ({ ok: false, code, message });

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generateWorldCode(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

export interface DirectoryServiceOptions {
  directory: DirectoryStore;
  users: UserStore;
  now?: () => number;
  /** 04 §13: 10 world creations per account per day. */
  creations?: Limiter;
  /** 20 code lookups per user per 10 minutes (the lookup is a code oracle). */
  lookups?: Limiter;
}

export const toMemberView = (m: MemberRecord): WorldMember => ({ worldId: m.worldId, userId: m.userId, characterId: m.characterId, joinedAt: m.joinedAt, lastPlayedAt: m.lastPlayedAt });

export function createDirectoryService(opts: DirectoryServiceOptions) {
  const { directory, users } = opts;
  const now = opts.now ?? Date.now;
  const creations = opts.creations ?? createLimiter(10, 86_400_000);
  const lookups = opts.lookups ?? createLimiter(20, 10 * 60_000);

  async function ownerName(userId: string): Promise<string> {
    return (await users.findById(userId))?.displayName ?? 'Unknown';
  }

  /** `personal` adds the caller-specific fields (mine rows, create and join responses). */
  async function toRow(e: DirectoryEntry, caller: string, personal: boolean): Promise<WorldRow> {
    const w = e.world;
    const row: WorldRow = {
      id: w.id,
      name: w.name,
      ownerDisplayName: await ownerName(w.ownerUserId),
      maxPlayers: w.maxPlayers,
      online: e.online,
      members: Math.max(1, e.members),
      visibility: w.visibility,
      status: w.status,
      objectives: e.objectives,
      islandCount: w.islandCount,
      createdAt: w.createdAt,
    };
    if (personal) {
      row.checkpointIslandId = e.checkpointIslandId;
      row.lastPlayedAt = e.member?.lastPlayedAt ?? null;
      if (e.member) row.characterId = e.member.characterId;
    }
    if (w.code && w.ownerUserId === caller) row.code = w.code;
    return row;
  }

  return {
    async create(user: AuthUser, input: CreateWorldRequest): Promise<DirectoryResult<{ world: WorldRow }>> {
      if (user.isGuest) return fail('guest_forbidden', 'sign up to create worlds; guests can only join');
      if (!creations.allowed(user.id, now())) return fail('rate_limited', 'too many worlds created today; try again tomorrow');
      const seed = input.seed ?? randomInt(0, 0xffffffff);
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const record = await directory.createWorld({
            name: input.name,
            ownerUserId: user.id,
            seed,
            maxPlayers: input.maxPlayers,
            visibility: input.visibility,
            code: input.visibility === 'private' ? generateWorldCode() : null,
            generatorVersion: GENERATOR_VERSION,
            schemaVersion: SAVE_SCHEMA_VERSION,
            islandCount: islandCountFor(seed),
            ownerCharacterId: user.characterId,
          });
          creations.hit(user.id, now());
          const entry = await directory.getEntry(record.id, user.id, now());
          if (!entry) return fail('internal', 'world was created but could not be read back');
          return { ok: true, world: await toRow(entry, user.id, true) };
        } catch (err) {
          if (!(err instanceof WorldCodeTakenError)) throw err;
        }
      }
      return fail('internal', 'could not allocate a world code; try again');
    },

    async list(user: AuthUser, query: ListWorldsQuery): Promise<ListWorldsResponse> {
      const { entries, nextCursor } = await directory.listEntries({ ...query, userId: user.id, now: now(), limit: WORLD_PAGE_SIZE });
      const worlds = await Promise.all(entries.map((e) => toRow(e, user.id, query.tab === 'mine')));
      return { worlds, nextCursor };
    },

    async lookup(user: AuthUser, input: LookupWorldRequest): Promise<DirectoryResult<{ world: WorldRow }>> {
      if (!lookups.allowed(user.id, now())) return fail('rate_limited', 'too many code lookups; wait a few minutes');
      lookups.hit(user.id, now());
      const found = await directory.findWorldByCode(input.code);
      const entry = found ? await directory.getEntry(found.id, user.id, now()) : null;
      if (!entry) return fail('world_not_found', 'no world has that code');
      if (entry.member?.bannedAt) return fail('banned', 'you are banned from this world');
      return { ok: true, world: await toRow(entry, '', false) };
    },

    async join(user: AuthUser, worldId: string, input: JoinWorldRequest): Promise<DirectoryResult<{ world: WorldRow; member: WorldMember }>> {
      const world = await directory.findWorld(worldId);
      if (!world) return fail('world_not_found', 'that world does not exist');
      const existing = await directory.getMember(worldId, user.id);
      if (existing?.bannedAt) return fail('banned', 'you are banned from this world');
      if (world.visibility === 'private' && !existing && input.code !== world.code) return fail('bad_code', 'that join code is not correct');
      const before = await directory.getEntry(worldId, user.id, now());
      if (!existing && before && before.online >= world.maxPlayers) return fail('world_full', `this world is full (${world.maxPlayers} of ${world.maxPlayers} players online)`);
      const member = await directory.addMember({ worldId, userId: user.id, characterId: input.characterId, now: now() });
      const entry = await directory.getEntry(worldId, user.id, now());
      if (!entry) return fail('world_not_found', 'that world does not exist');
      return { ok: true, world: await toRow(entry, user.id, true), member: toMemberView(member) };
    },
  };
}

export type DirectoryService = ReturnType<typeof createDirectoryService>;
