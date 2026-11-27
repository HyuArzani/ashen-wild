import { readFileSync } from 'node:fs';
import { createPgWorldStore, parseSslMode } from './pg-store';
import { createFileWorldStore, type WorldStore } from './store';

/**
 * Picks the world store from the environment:
 * - DATABASE_URL set → PostgreSQL (local container or Supabase), with
 *   DATABASE_SSL = disable | require | verify and optional DATABASE_CA_CERT (file path);
 * - otherwise JSON files under ASHEN_DATA_DIR (or the given default directory).
 */
export async function storeFromEnv(env: NodeJS.ProcessEnv, defaultDataDir: string): Promise<WorldStore> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return createFileWorldStore(env.ASHEN_DATA_DIR ?? defaultDataDir);
  const caPath = env.DATABASE_CA_CERT?.trim();
  return createPgWorldStore({
    connectionString: url,
    ssl: parseSslMode(env.DATABASE_SSL),
    caCert: caPath ? readFileSync(caPath, 'utf8') : undefined,
    maxConnections: env.DATABASE_POOL_MAX ? Number(env.DATABASE_POOL_MAX) : undefined,
  });
}
