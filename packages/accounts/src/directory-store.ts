import type { CharacterId } from '@ashen/game-data';
import type { ListWorldsQuery, ObjectivesSummary, WorldStatus, WorldVisibility } from '@ashen/protocol';

/**
 * World directory storage (ADR 0005, 04 §14). Signatures only in the M10
 * contract phase; file and Postgres implementations land in the build phase.
 *
 * Writers, one per table or file:
 *  - web app (DirectoryStore): worlds, world_members (everything except last_played_at and checkpoint_island_id in Postgres)
 *  - game server (PresenceStore): room_presence, last_played_at, checkpoint_island_id, world_saves
 * File store layout under ASHEN_DATA_DIR (web and server must share it):
 *  worlds.json + members.json written by the web app; presence/<worldId>.json
 *  and saves/<worldId>.json written by the game server. Atomic write-rename.
 *  In the file store `last_played_at` lives in presence/<worldId>.json
 *  (`played: { [userId]: epochMs }`, and `checkpoints: { [userId]: islandId }`)
 *  so two processes never write one file;
 *  DirectoryStore reads merge it into MemberRecord.lastPlayedAt.
 */

export interface WorldRecord {
  id: string;
  name: string;
  ownerUserId: string;
  seed: number;
  maxPlayers: number;
  visibility: WorldVisibility;
  /** 6 characters; null for public worlds. Unique among private worlds. */
  code: string | null;
  status: WorldStatus;
  generatorVersion: number;
  schemaVersion: number;
  /** M13: islands in the world's plan (`worlds.island_count`); 2 for rows written before the archipelago. */
  islandCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface MemberRecord {
  worldId: string;
  userId: string;
  characterId: CharacterId;
  joinedAt: number;
  lastPlayedAt: number | null;
  /** Set by the (P1) ban endpoint; the join and hello checks already honour it. */
  bannedAt: number | null;
}

/** Everything one directory row needs except the owner's display name (the service resolves it from the user store); the service never parses a save. */
export interface DirectoryEntry {
  world: WorldRecord;
  /** Non-banned members. */
  members: number;
  /** 0 when the presence row is older than PRESENCE_STALE_MS. */
  online: number;
  objectives: ObjectivesSummary | null;
  /** The caller's membership row (with merged lastPlayedAt); null when not a member. */
  member: MemberRecord | null;
  /** The caller's checkpoint island as last recorded by the game server; the world's first island (`DEFAULT_CHECKPOINT_ISLAND_ID`) until one is recorded. */
  checkpointIslandId: string;
}

/** First island of every world (`island_0`); where a member with no recorded checkpoint starts (Hearth Isle). */
export const DEFAULT_CHECKPOINT_ISLAND_ID = 'island_0';

/** Presence rows are written every 10 s; older than this counts as offline. */
export const PRESENCE_INTERVAL_MS = 10_000;
export const PRESENCE_STALE_MS = 30_000;

export class WorldCodeTakenError extends Error {
  constructor() {
    super('world code already in use');
  }
}

export interface NewWorldInput {
  name: string;
  ownerUserId: string;
  seed: number;
  maxPlayers: number;
  visibility: WorldVisibility;
  code: string | null;
  generatorVersion: number;
  schemaVersion: number;
  /** M13: `islandCountFor(seed)` from worldgen, computed by the service. */
  islandCount: number;
  /** Owner's character, stored on the owner's membership row. */
  ownerCharacterId: CharacterId;
}

export interface ListEntriesInput extends ListWorldsQuery {
  userId: string;
  now: number;
  limit: number;
}

/** Read and write side used by the web app (directory service). */
export interface DirectoryStore {
  readonly label: string;
  /** Mints the id; inserts the world and the owner's membership atomically. Throws WorldCodeTakenError. */
  createWorld(input: NewWorldInput): Promise<WorldRecord>;
  findWorld(id: string): Promise<WorldRecord | null>;
  /** Private worlds only. */
  findWorldByCode(code: string): Promise<WorldRecord | null>;
  /** Ordering per the protocol doc (all: free slots, full, newest; mine: last played). Cursor is store-defined and opaque. */
  listEntries(input: ListEntriesInput): Promise<{ entries: DirectoryEntry[]; nextCursor: string | null }>;
  /** One entry for a known world, shaped like a list row for `userId`. */
  getEntry(worldId: string, userId: string, now: number): Promise<DirectoryEntry | null>;
  getMember(worldId: string, userId: string): Promise<MemberRecord | null>;
  /** Insert-if-absent: an existing row is returned unchanged (the first character sticks). */
  addMember(input: { worldId: string; userId: string; characterId: CharacterId; now: number }): Promise<MemberRecord>;
  close(): Promise<void>;
}

/** What the game server may read at hello (a subset of DirectoryStore, read only). */
export type WorldAccess = Pick<DirectoryStore, 'findWorld' | 'getMember'>;

/** Written only by the game server. */
export interface PresenceStore {
  /** Upserts online count; called every PRESENCE_INTERVAL_MS per loaded room. */
  recordPresence(worldId: string, online: number, now: number): Promise<void>;
  /** On room unload. */
  clearPresence(worldId: string): Promise<void>;
  /** Stamps last_played_at for users who were connected during the interval. */
  touchPlayed(worldId: string, userIds: readonly string[], now: number): Promise<void>;
  /** Records each given user's checkpoint island id (`checkpoint_island_id`; file store: presence `checkpoints`). Called when a checkpoint changes and when a player is parked. */
  recordCheckpoints(worldId: string, islandIdByUserId: Readonly<Record<string, string>>): Promise<void>;
  close(): Promise<void>;
}
