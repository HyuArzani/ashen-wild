import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { renameWithRetry } from './atomic-rename';
import { join } from 'node:path';
import {
  DEFAULT_CHECKPOINT_ISLAND_ID,
  PRESENCE_STALE_MS,
  WorldCodeTakenError,
  type DirectoryEntry,
  type DirectoryStore,
  type ListEntriesInput,
  type MemberRecord,
  type PresenceStore,
  type WorldRecord,
} from './directory-store';

/**
 * JSON-file directory (no Postgres). Layout under the shared data dir:
 *   worlds.json, members.json            written only by the web app
 *   presence/<worldId>.json              written only by the game server
 * Reads hit the disk every call, so the other process's writes are seen;
 * writes are atomic renames. `last_played_at` lives in the presence file
 * (`played`) and is merged into member rows on read.
 */

interface PresenceFile {
  online: number;
  updatedAt: number;
  played: Record<string, number>;
  /** Written only by the game server (M11); absent in files written before it. */
  checkpoints?: Record<string, string>;
}

const safeId = (id: string): string => encodeURIComponent(id);

function readJson<T>(path: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameWithRetry(tmp, path);
}

const readPresence = (dir: string, worldId: string): PresenceFile => readJson<PresenceFile>(join(dir, 'presence', `${safeId(worldId)}.json`), { online: 0, updatedAt: 0, played: {} });

export const encodeCursor = (offset: number): string => Buffer.from(String(offset)).toString('base64url');
export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const n = Number(Buffer.from(cursor, 'base64url').toString());
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

/** `now` is injectable so tests control `createdAt` (ties are broken by world id in the listing). */
export function createFileDirectoryStore(dir: string, clock: () => number = Date.now): DirectoryStore {
  mkdirSync(join(dir, 'presence'), { recursive: true });
  const worldsPath = join(dir, 'worlds.json');
  const membersPath = join(dir, 'members.json');
  // rows written before M13 have no islandCount: they are the two-island worlds
  const worlds = (): WorldRecord[] => readJson<{ worlds: WorldRecord[] }>(worldsPath, { worlds: [] }).worlds.map((w) => (typeof w.islandCount === 'number' ? w : { ...w, islandCount: 2 }));
  // rows written by 1126481 lack `joinedAt` (a function was serialised away): fall back to the world's createdAt
  const members = (): MemberRecord[] => {
    const rows = readJson<{ members: MemberRecord[] }>(membersPath, { members: [] }).members;
    if (rows.every((m) => typeof m.joinedAt === 'number')) return rows;
    const created = new Map(worlds().map((w) => [w.id, w.createdAt]));
    return rows.map((m) => (typeof m.joinedAt === 'number' ? m : { ...m, joinedAt: created.get(m.worldId) ?? 0 }));
  };

  const withPlayed = (m: MemberRecord): MemberRecord => {
    const played = readPresence(dir, m.worldId).played[m.userId];
    return { ...m, lastPlayedAt: played ?? m.lastPlayedAt };
  };
  const onlineOf = (worldId: string, now: number): number => {
    const p = readPresence(dir, worldId);
    return now - p.updatedAt < PRESENCE_STALE_MS ? p.online : 0;
  };
  const entryFor = (world: WorldRecord, userId: string, all: MemberRecord[], now: number): DirectoryEntry => {
    const mine = all.filter((m) => m.worldId === world.id);
    const own = mine.find((m) => m.userId === userId);
    return {
      world,
      members: mine.filter((m) => m.bannedAt === null).length,
      online: onlineOf(world.id, now),
      objectives: null,
      member: own ? withPlayed(own) : null,
      checkpointIslandId: readPresence(dir, world.id).checkpoints?.[userId] ?? DEFAULT_CHECKPOINT_ISLAND_ID,
    };
  };

  return {
    label: `directory files ${dir}`,
    async createWorld(input) {
      const all = worlds();
      if (input.code !== null && all.some((w) => w.code === input.code)) throw new WorldCodeTakenError();
      const createdNow = clock();
      const { ownerCharacterId, ...fields } = input;
      const record: WorldRecord = { ...fields, id: randomUUID(), status: 'open', createdAt: createdNow, updatedAt: createdNow };
      // members first: a world row without an owner member would be listed wrongly if we crashed between writes
      const owner: MemberRecord = { worldId: record.id, userId: input.ownerUserId, characterId: ownerCharacterId, joinedAt: createdNow, lastPlayedAt: null, bannedAt: null };
      writeJson(membersPath, { members: [...members(), owner] });
      writeJson(worldsPath, { worlds: [...all, record] });
      return { ...record };
    },
    async findWorld(id) {
      const w = worlds().find((x) => x.id === id);
      return w ? { ...w } : null;
    },
    async findWorldByCode(code) {
      const w = worlds().find((x) => x.code === code && x.visibility === 'private');
      return w ? { ...w } : null;
    },
    async listEntries(input: ListEntriesInput) {
      const all = members();
      const needle = input.q?.toLowerCase();
      let entries = worlds()
        .filter((w) => (input.tab === 'all' ? w.visibility === 'public' : all.some((m) => m.worldId === w.id && m.userId === input.userId && m.bannedAt === null)))
        .filter((w) => !needle || w.name.toLowerCase().includes(needle))
        .map((w) => entryFor(w, input.userId, all, input.now));
      const free = (e: DirectoryEntry): number => (e.online < e.world.maxPlayers ? 0 : 1);
      const played = (e: DirectoryEntry): number => e.member?.lastPlayedAt ?? e.member?.joinedAt ?? 0;
      entries = entries.sort((a, b) =>
        input.tab === 'all' ? free(a) - free(b) || b.world.createdAt - a.world.createdAt || a.world.id.localeCompare(b.world.id) : played(b) - played(a) || a.world.id.localeCompare(b.world.id),
      );
      const offset = decodeCursor(input.cursor);
      return { entries: entries.slice(offset, offset + input.limit), nextCursor: offset + input.limit < entries.length ? encodeCursor(offset + input.limit) : null };
    },
    async getEntry(worldId, userId, now) {
      const w = worlds().find((x) => x.id === worldId);
      return w ? entryFor(w, userId, members(), now) : null;
    },
    async getMember(worldId, userId) {
      const m = members().find((x) => x.worldId === worldId && x.userId === userId);
      return m ? withPlayed(m) : null;
    },
    async addMember({ worldId, userId, characterId, now }) {
      const all = members();
      const found = all.find((x) => x.worldId === worldId && x.userId === userId);
      if (found) return withPlayed(found);
      const record: MemberRecord = { worldId, userId, characterId, joinedAt: now, lastPlayedAt: null, bannedAt: null };
      writeJson(membersPath, { members: [...all, record] });
      return { ...record };
    },
    async close() {},
  };
}

/** Game-server side of the file store: one file per world, written only by the game server. */
export function createFilePresenceStore(dir: string): PresenceStore {
  mkdirSync(join(dir, 'presence'), { recursive: true });
  const update = (worldId: string, fn: (p: PresenceFile) => PresenceFile): void => writeJson(join(dir, 'presence', `${safeId(worldId)}.json`), fn(readPresence(dir, worldId)));
  return {
    async recordPresence(worldId, online, now) {
      update(worldId, (p) => ({ ...p, online, updatedAt: now }));
    },
    async clearPresence(worldId) {
      update(worldId, (p) => ({ ...p, online: 0, updatedAt: 0 }));
    },
    async touchPlayed(worldId, userIds, now) {
      if (userIds.length === 0) return;
      update(worldId, (p) => ({ ...p, played: { ...p.played, ...Object.fromEntries(userIds.map((u) => [u, now])) } }));
    },
    async recordCheckpoints(worldId, islandIdByUserId) {
      if (Object.keys(islandIdByUserId).length === 0) return;
      update(worldId, (p) => ({ ...p, checkpoints: { ...p.checkpoints, ...islandIdByUserId } }));
    },
    async close() {},
  };
}
