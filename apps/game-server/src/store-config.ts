import { readFileSync } from 'node:fs';
import {
  createFileDirectoryStore,
  createFilePresenceStore,
  createFileSatchelStore,
  createPgSatchelStoreWith,
  createPgDirectoryStoreWith,
  createPgPool,
  createPgPresenceStoreWith,
  resolveDataDir,
  type PresenceStore,
  type SatchelStore,
  type WorldAccess,
} from '@ashen/accounts';
import { createPgWorldStoreWith, parseSslMode, redactUrl } from './pg-store';
import { createFileSaveStore, type WorldSaveStore } from './store';

export interface ServerStores {
  /** World saves; the room is the only writer. */
  saves: WorldSaveStore;
  /** Read-only view of the directory (worlds and members), used at hello. */
  access: WorldAccess;
  /** room_presence and last_played_at; the game server is the only writer. */
  presence: PresenceStore;
  /** Satchels and transfer rows; the game server is the only writer. */
  satchels: SatchelStore;
}

/** File stores under one data dir: saves/, presence/ (written here) and worlds.json, members.json (read only). */
export function fileStores(dir: string): ServerStores {
  return { saves: createFileSaveStore(dir), access: createFileDirectoryStore(dir), presence: createFilePresenceStore(dir), satchels: createFileSatchelStore(dir) };
}

/**
 * Picks the stores from the environment:
 * - DATABASE_URL set → PostgreSQL (local container or Supabase), with
 *   DATABASE_SSL = disable | require | verify and optional DATABASE_CA_CERT (file path);
 * - otherwise JSON files under ASHEN_DATA_DIR (default: `.ashen-data` at the repo root, shared with the web app).
 */
export async function storesFromEnv(env: NodeJS.ProcessEnv): Promise<ServerStores> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return fileStores(resolveDataDir(env));
  const caPath = env.DATABASE_CA_CERT?.trim();
  const pool = createPgPool({
    connectionString: url,
    ssl: parseSslMode(env.DATABASE_SSL),
    caCert: caPath ? readFileSync(caPath, 'utf8') : undefined,
    maxConnections: env.DATABASE_POOL_MAX ? Number(env.DATABASE_POOL_MAX) : undefined,
  });
  const saves = createPgWorldStoreWith(pool, `postgres ${redactUrl(url)}`);
  try {
    await saves.migrate();
  } catch (err) {
    await pool.end().catch(() => undefined);
    throw err;
  }
  // one pool, closed once through `saves`
  return { saves, access: createPgDirectoryStoreWith(pool, 'directory postgres'), presence: createPgPresenceStoreWith(pool), satchels: createPgSatchelStoreWith(pool) };
}
