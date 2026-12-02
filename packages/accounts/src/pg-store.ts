import pg from 'pg';
import type { CharacterId } from '@ashen/game-data';
import { ACCOUNTS_SQL } from './schema';
import { EmailTakenError, type UserRecord, type UserStore } from './store';

export interface Queryable {
  query(text: string, values?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

const COLUMNS = 'user_id, email, password_hash, display_name, character_id, is_guest, extract(epoch from created_at) * 1000 as created_ms';

function toUser(row: Record<string, unknown>): UserRecord {
  return {
    id: row.user_id as string,
    email: (row.email as string | null) ?? null,
    passwordHash: (row.password_hash as string | null) ?? null,
    displayName: row.display_name as string,
    characterId: row.character_id as CharacterId,
    isGuest: row.is_guest as boolean,
    createdAt: Number(row.created_ms),
  };
}

const isUniqueViolation = (err: unknown): boolean => typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';

export function createPgUserStoreWith(db: Queryable, label: string): UserStore & { migrate(): Promise<void> } {
  const one = async (text: string, values: readonly unknown[]): Promise<UserRecord | null> => {
    const res = await db.query(text, values);
    return res.rows[0] ? toUser(res.rows[0]) : null;
  };
  const guardEmail = async <T>(run: () => Promise<T>): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (isUniqueViolation(err)) throw new EmailTakenError();
      throw err;
    }
  };
  return {
    label,
    async migrate() {
      await db.query(ACCOUNTS_SQL);
    },
    createUser: (input) =>
      guardEmail(async () => {
        const row = await one(
          `insert into ashen_users (user_id, email, password_hash, display_name, character_id, is_guest)
           values (gen_random_uuid()::text, $1, $2, $3, $4, $5) returning ${COLUMNS}`,
          [input.email, input.passwordHash, input.displayName, input.characterId, input.isGuest],
        );
        if (!row) throw new Error('insert returned no row');
        return row;
      }),
    findById: (id) => one(`select ${COLUMNS} from ashen_users where user_id = $1`, [id]),
    findByEmail: (email) => one(`select ${COLUMNS} from ashen_users where email = $1`, [email]),
    upgradeGuest: (id, email, passwordHash) =>
      guardEmail(() =>
        one(`update ashen_users set email = $2, password_hash = $3, is_guest = false where user_id = $1 and is_guest returning ${COLUMNS}`, [id, email, passwordHash]),
      ),
    updateProfile: (id, patch) =>
      one(
        `update ashen_users set display_name = coalesce($2, display_name), character_id = coalesce($3, character_id) where user_id = $1 returning ${COLUMNS}`,
        [id, patch.displayName ?? null, patch.characterId ?? null],
      ),
    async createSession(userId, tokenHash, expiresAt) {
      await db.query('insert into ashen_sessions (token_hash, user_id, expires_at) values ($1, $2, to_timestamp($3 / 1000.0))', [tokenHash, userId, expiresAt]);
    },
    async findSession(tokenHash, now) {
      const res = await db.query(
        `select s.expires_at_ms, u.user_id, u.email, u.password_hash, u.display_name, u.character_id, u.is_guest, extract(epoch from u.created_at) * 1000 as created_ms
         from (select user_id, extract(epoch from expires_at) * 1000 as expires_at_ms from ashen_sessions
               where token_hash = $1 and expires_at > to_timestamp($2 / 1000.0)) s
         join ashen_users u on u.user_id = s.user_id`,
        [tokenHash, now],
      );
      const row = res.rows[0];
      return row ? { user: toUser(row), expiresAt: Number(row.expires_at_ms) } : null;
    },
    async extendSession(tokenHash, expiresAt) {
      await db.query('update ashen_sessions set expires_at = to_timestamp($2 / 1000.0) where token_hash = $1', [tokenHash, expiresAt]);
    },
    async deleteSession(tokenHash) {
      await db.query('delete from ashen_sessions where token_hash = $1', [tokenHash]);
    },
    close: () => db.end(),
  };
}

export interface PgUserStoreOptions {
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

export async function createPgUserStore(opts: PgUserStoreOptions): Promise<UserStore> {
  const ssl = opts.ssl === 'disable' ? false : opts.ssl === 'require' ? { rejectUnauthorized: false } : opts.caCert ? { rejectUnauthorized: true, ca: opts.caCert } : { rejectUnauthorized: true };
  const pool = new pg.Pool({ connectionString: stripSslParams(opts.connectionString), ssl, max: opts.maxConnections ?? 5, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000 });
  pool.on('error', (err) => console.error('postgres pool error:', err.message));
  const store = createPgUserStoreWith(pool, 'users postgres');
  try {
    await store.migrate();
  } catch (err) {
    await pool.end().catch(() => undefined);
    throw err;
  }
  return store;
}
