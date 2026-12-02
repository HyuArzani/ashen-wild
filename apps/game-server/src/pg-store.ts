import { readFileSync } from 'node:fs';
import pg from 'pg';
import type { WorldSave } from '@ashen/protocol';
import { worldIdFor } from './room';
import { decodeSave, type WorldStore } from './store';

/**
 * PostgreSQL world store. Works with any Postgres 13+, including a Supabase
 * project: use its connection string (direct, session pooler or transaction
 * pooler) and DATABASE_SSL=require.
 */

export type SslMode = 'disable' | 'require' | 'verify';

/** Minimal query surface so tests can supply a fake instead of a live database. */
export interface Queryable {
  query(text: string, values?: readonly unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}

// boot migrations, in order: worlds (M0) then accounts (M9)
const SCHEMA_SQL = ['001_worlds.sql', '002_accounts.sql'].map((f) => readFileSync(new URL(`../sql/${f}`, import.meta.url), 'utf8')).join('\n');

export const parseSslMode = (raw: string | undefined): SslMode => {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === '' || v === 'disable' || v === 'false' || v === 'off') return 'disable';
  if (v === 'verify' || v === 'verify-full') return 'verify';
  return 'require';
};

/** pg lets `sslmode` in the URL override the `ssl` option, so it is removed and DATABASE_SSL decides. */
export function stripSslParams(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    for (const key of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) url.searchParams.delete(key);
    return url.toString();
  } catch {
    return connectionString;
  }
}

/** `require` encrypts without verifying the chain (Supabase's CA is not in Node's store); `verify` checks it, optionally against a CA file. */
export function sslOption(mode: SslMode, caCert?: string): pg.PoolConfig['ssl'] {
  if (mode === 'disable') return false;
  if (mode === 'require') return { rejectUnauthorized: false };
  return caCert ? { rejectUnauthorized: true, ca: caCert } : { rejectUnauthorized: true };
}

/** Logs a connection target without its password. */
export function redactUrl(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    if (url.password) url.password = '***';
    return url.toString();
  } catch {
    return 'postgres (unparseable url)';
  }
}

export function createPgWorldStoreWith(db: Queryable, label: string): WorldStore & { migrate(): Promise<void> } {
  let closed = false;
  return {
    label,
    async migrate() {
      await db.query(SCHEMA_SQL);
    },
    async load(templateId, seed) {
      const res = await db.query('select data from ashen_worlds where world_id = $1', [worldIdFor(templateId, seed)]);
      const row = res.rows[0];
      return row ? decodeSave(row.data) : null;
    },
    async save(templateId, seed, save: WorldSave) {
      await db.query(
        `insert into ashen_worlds (world_id, template_id, seed, schema_version, data)
         values ($1, $2, $3, $4, $5::jsonb)
         on conflict (world_id) do update
           set data = excluded.data, schema_version = excluded.schema_version, updated_at = now()`,
        [worldIdFor(templateId, seed), templateId, seed, save.schemaVersion, JSON.stringify(save)],
      );
    },
    async close() {
      if (closed) return;
      closed = true;
      await db.end();
    },
  };
}

export interface PgStoreOptions {
  connectionString: string;
  ssl: SslMode;
  caCert?: string;
  maxConnections?: number;
}

/** Connects, creates the table if needed, and returns the store. Throws when the database is unreachable. */
export async function createPgWorldStore(opts: PgStoreOptions): Promise<WorldStore> {
  const pool = new pg.Pool({
    connectionString: stripSslParams(opts.connectionString),
    ssl: sslOption(opts.ssl, opts.caCert),
    max: opts.maxConnections ?? 5,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
  });
  // an idle client dropping (e.g. pooler restart) must not crash the process
  pool.on('error', (err) => console.error('postgres pool error:', err.message));
  const store = createPgWorldStoreWith(pool, `postgres ${redactUrl(opts.connectionString)}`);
  try {
    await store.migrate();
  } catch (err) {
    await pool.end().catch(() => undefined);
    throw err;
  }
  return store;
}
