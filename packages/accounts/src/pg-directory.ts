import pg from 'pg';
import type { CharacterId } from '@ashen/game-data';
import type { WorldVisibility, WorldStatus } from '@ashen/protocol';
import { decodeCursor, encodeCursor } from './file-directory';
import { ACCOUNTS_SQL, CHECKPOINTS_SQL, DIRECTORY_SQL, ISLAND_COUNT_SQL } from './schema';
import {
  DEFAULT_CHECKPOINT_ISLAND_ID,
  PRESENCE_STALE_MS,
  WorldCodeTakenError,
  type DirectoryEntry,
  type DirectoryStore,
  type MemberRecord,
  type PresenceStore,
  type WorldRecord,
} from './directory-store';
import type { Queryable } from './pg-store';

type Row = Record<string, unknown>;
const ms = (col: string): string => `extract(epoch from ${col}) * 1000`;
const WORLD_COLS = `w.world_id, w.name, w.owner_user_id, w.seed, w.max_players, w.visibility, w.code, w.status, w.generator_version, w.schema_version, w.island_count, ${ms('w.created_at')} as created_ms, ${ms('w.updated_at')} as updated_ms`;
const MEMBER_COLS = `m.world_id, m.user_id, m.character_id, ${ms('m.joined_at')} as joined_ms, ${ms('m.last_played_at')} as played_ms, ${ms('m.banned_at')} as banned_ms`;

const num = (v: unknown): number => Number(v);
const optNum = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

const toWorld = (r: Row): WorldRecord => ({
  id: r.world_id as string,
  name: r.name as string,
  ownerUserId: r.owner_user_id as string,
  seed: num(r.seed),
  maxPlayers: num(r.max_players),
  visibility: r.visibility as WorldVisibility,
  code: (r.code as string | null) ?? null,
  status: r.status as WorldStatus,
  generatorVersion: num(r.generator_version),
  schemaVersion: num(r.schema_version),
  islandCount: r.island_count === null || r.island_count === undefined ? 2 : num(r.island_count),
  createdAt: num(r.created_ms),
  updatedAt: num(r.updated_ms),
});
const toMember = (r: Row, p = ''): MemberRecord => ({
  worldId: r[`${p}world_id`] as string,
  userId: r[`${p}user_id`] as string,
  characterId: r[`${p}character_id`] as CharacterId,
  joinedAt: num(r[`${p}joined_ms`]),
  lastPlayedAt: optNum(r[`${p}played_ms`]),
  bannedAt: optNum(r[`${p}banned_ms`]),
});
const isUniqueViolation = (err: unknown): boolean => typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';

/** Directory entry query: world + live presence + member count + the caller's membership. */
const ENTRY_SQL = `select ${WORLD_COLS}, mem.checkpoint_island_id, mem.world_id as m_world_id, mem.user_id as m_user_id, mem.character_id as m_character_id, ${ms('mem.joined_at')} as m_joined_ms, ${ms('mem.last_played_at')} as m_played_ms, ${ms('mem.banned_at')} as m_banned_ms,
    (select count(*) from ashen_world_members c where c.world_id = w.world_id and c.banned_at is null) as member_count,
    case when p.updated_at > to_timestamp(($2::bigint - ${PRESENCE_STALE_MS}) / 1000.0) then p.online else 0 end as online
  from ashen_worlds w
  left join ashen_room_presence p on p.world_id = w.world_id
  left join ashen_world_members mem on mem.world_id = w.world_id and mem.user_id = $1`;

function toEntry(r: Row): DirectoryEntry {
  return {
    world: toWorld(r),
    members: num(r.member_count),
    online: num(r.online),
    objectives: null,
    member: r.m_user_id === null || r.m_user_id === undefined ? null : toMember(r, 'm_'),
    checkpointIslandId: typeof r.checkpoint_island_id === 'string' ? r.checkpoint_island_id : DEFAULT_CHECKPOINT_ISLAND_ID,
  };
}

/** `ownsPool: false` makes close() a no-op, for a pool shared with other stores. */
export function createPgDirectoryStoreWith(db: Queryable, label: string, ownsPool = false): DirectoryStore & { migrate(): Promise<void> } {
  return {
    label,
    async migrate() {
      await db.query(ACCOUNTS_SQL);
      await db.query(DIRECTORY_SQL);
      await db.query(CHECKPOINTS_SQL);
      await db.query(ISLAND_COUNT_SQL);
    },
    async createWorld(input) {
      const { ownerCharacterId, ...f } = input;
      try {
        // one statement, so the world and the owner's membership appear together
        const res = await db.query(
          `with w as (
             insert into ashen_worlds (world_id, name, owner_user_id, seed, max_players, visibility, code, generator_version, schema_version, island_count)
             values (gen_random_uuid()::text, $1, $2, $3, $4, $5, $6, $7, $8, $10)
             returning *
           ), m as (
             insert into ashen_world_members (world_id, user_id, character_id) select world_id, owner_user_id, $9 from w
           )
           select ${WORLD_COLS} from w`,
          [f.name, f.ownerUserId, f.seed, f.maxPlayers, f.visibility, f.code, f.generatorVersion, f.schemaVersion, ownerCharacterId, f.islandCount],
        );
        const row = res.rows[0];
        if (!row) throw new Error('insert returned no row');
        return toWorld(row);
      } catch (err) {
        if (isUniqueViolation(err)) throw new WorldCodeTakenError();
        throw err;
      }
    },
    async findWorld(id) {
      const res = await db.query(`select ${WORLD_COLS} from ashen_worlds w where w.world_id = $1`, [id]);
      return res.rows[0] ? toWorld(res.rows[0]) : null;
    },
    async findWorldByCode(code) {
      const res = await db.query(`select ${WORLD_COLS} from ashen_worlds w where w.code = $1 and w.visibility = 'private'`, [code]);
      return res.rows[0] ? toWorld(res.rows[0]) : null;
    },
    async listEntries(input) {
      const offset = decodeCursor(input.cursor);
      const all = input.tab === 'all';
      const res = await db.query(
        `select * from (${ENTRY_SQL}
           where ${all ? `w.visibility = 'public'` : 'mem.user_id is not null and mem.banned_at is null'}
             and ($3::text is null or position(lower($3) in lower(w.name)) > 0)) t
         order by ${all ? 'case when online < max_players then 0 else 1 end, created_ms desc, world_id' : 'coalesce(m_played_ms, m_joined_ms) desc, world_id'}
         limit $4 offset $5`,
        [input.userId, input.now, input.q ?? null, input.limit + 1, offset],
      );
      const rows = res.rows.slice(0, input.limit).map(toEntry);
      return { entries: rows, nextCursor: res.rows.length > input.limit ? encodeCursor(offset + input.limit) : null };
    },
    async getEntry(worldId, userId, now) {
      const res = await db.query(`${ENTRY_SQL} where w.world_id = $3`, [userId, now, worldId]);
      return res.rows[0] ? toEntry(res.rows[0]) : null;
    },
    async getMember(worldId, userId) {
      const res = await db.query(`select ${MEMBER_COLS} from ashen_world_members m where m.world_id = $1 and m.user_id = $2`, [worldId, userId]);
      return res.rows[0] ? toMember(res.rows[0]) : null;
    },
    async addMember({ worldId, userId, characterId, now }) {
      await db.query('insert into ashen_world_members (world_id, user_id, character_id, joined_at) values ($1, $2, $3, to_timestamp($4 / 1000.0)) on conflict (world_id, user_id) do nothing', [worldId, userId, characterId, now]);
      const res = await db.query(`select ${MEMBER_COLS} from ashen_world_members m where m.world_id = $1 and m.user_id = $2`, [worldId, userId]);
      if (!res.rows[0]) throw new Error('member row missing after insert');
      return toMember(res.rows[0]);
    },
    close: async () => {
      if (ownsPool) await db.end();
    },
  };
}

export function createPgPresenceStoreWith(db: Queryable, ownsPool = false): PresenceStore {
  return {
    async recordPresence(worldId, online, now) {
      await db.query(
        'insert into ashen_room_presence (world_id, online, updated_at) values ($1, $2, to_timestamp($3 / 1000.0)) on conflict (world_id) do update set online = excluded.online, updated_at = excluded.updated_at',
        [worldId, online, now],
      );
    },
    async clearPresence(worldId) {
      await db.query('delete from ashen_room_presence where world_id = $1', [worldId]);
    },
    async touchPlayed(worldId, userIds, now) {
      if (userIds.length === 0) return;
      await db.query('update ashen_world_members set last_played_at = to_timestamp($3 / 1000.0) where world_id = $1 and user_id = any($2::text[])', [worldId, [...userIds], now]);
    },
    async recordCheckpoints(worldId, islandIdByUserId) {
      const entries = Object.entries(islandIdByUserId);
      if (entries.length === 0) return;
      await db.query(
        'update ashen_world_members m set checkpoint_island_id = v.island_id from unnest($2::text[], $3::text[]) as v(user_id, island_id) where m.world_id = $1 and m.user_id = v.user_id',
        [worldId, entries.map(([u]) => u), entries.map(([, i]) => i)],
      );
    },
    close: async () => {
      if (ownsPool) await db.end();
    },
  };
}

export interface PgDirectoryOptions {
  connectionString: string;
  ssl: 'disable' | 'require' | 'verify';
  caCert?: string;
  maxConnections?: number;
}

function stripSslParams(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return connectionString;
  }
}

export function createPgPool(opts: PgDirectoryOptions): pg.Pool {
  const ssl = opts.ssl === 'disable' ? false : opts.ssl === 'require' ? { rejectUnauthorized: false } : opts.caCert ? { rejectUnauthorized: true, ca: opts.caCert } : { rejectUnauthorized: true };
  const pool = new pg.Pool({ connectionString: stripSslParams(opts.connectionString), ssl, max: opts.maxConnections ?? 5, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000 });
  pool.on('error', (err) => console.error('postgres pool error:', err.message));
  return pool;
}

/** Connects, applies the accounts and directory schema, returns the store. */
export async function createPgDirectoryStore(opts: PgDirectoryOptions): Promise<DirectoryStore> {
  const pool = createPgPool(opts);
  const store = createPgDirectoryStoreWith(pool, 'directory postgres', true);
  try {
    await store.migrate();
  } catch (err) {
    await pool.end().catch(() => undefined);
    throw err;
  }
  return store;
}
