import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAuthService, type AuthService } from './service';
import { createDirectoryService, type DirectoryService } from './directory';
import { createFileDirectoryStore } from './file-directory';
import { createFileSatchelStore } from './file-satchel';
import { createPgSatchelStoreWith } from './pg-satchel';
import type { SatchelReader } from './satchel-store';
import { createPgDirectoryStore, createPgPool } from './pg-directory';
import type { DirectoryStore } from './directory-store';
import { resolveDataDir } from './data-dir';
import { createFileUserStore } from './file-store';
import { createPgUserStore } from './pg-store';
import type { UserStore } from './store';
import { ticketSecretFromEnv } from './ticket';

export * from './ticket';
export * from './atomic-rename';
export * from './crypto';
export * from './limiter';
export * from './service';
export * from './store';
export * from './directory-store';
export * from './satchel-store';
export * from './directory';
export * from './file-directory';
export * from './pg-directory';
export * from './file-satchel';
export * from './pg-satchel';
export * from './data-dir';
export * from './file-store';
export * from './pg-store';
export * from './schema';

/** Postgres when DATABASE_URL is set, else JSON files under ASHEN_DATA_DIR (default ./.ashen-data). */
export async function userStoreFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<UserStore> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return createFileUserStore(resolveDataDir(env));
  const mode = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  const caPath = env.DATABASE_CA_CERT?.trim();
  return createPgUserStore({
    connectionString: url,
    ssl: mode === '' || mode === 'disable' || mode === 'false' || mode === 'off' ? 'disable' : mode.startsWith('verify') ? 'verify' : 'require',
    caCert: caPath ? readFileSync(caPath, 'utf8') : undefined,
    maxConnections: env.DATABASE_POOL_MAX ? Number(env.DATABASE_POOL_MAX) : undefined,
  });
}

function pgOptions(env: NodeJS.ProcessEnv, url: string) {
  const mode = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  const caPath = env.DATABASE_CA_CERT?.trim();
  return {
    connectionString: url,
    ssl: mode === '' || mode === 'disable' || mode === 'false' || mode === 'off' ? ('disable' as const) : mode.startsWith('verify') ? ('verify' as const) : ('require' as const),
    caCert: caPath ? readFileSync(caPath, 'utf8') : undefined,
    maxConnections: env.DATABASE_POOL_MAX ? Number(env.DATABASE_POOL_MAX) : undefined,
  };
}

/** Postgres when DATABASE_URL is set, else JSON files in the shared data dir (see resolveDataDir). */
export async function directoryStoreFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<DirectoryStore> {
  const url = env.DATABASE_URL?.trim();
  return url ? createPgDirectoryStore(pgOptions(env, url)) : createFileDirectoryStore(resolveDataDir(env));
}

/** Read-only satchel access for the web app (the game server is the only writer). Postgres when DATABASE_URL is set, else files in the shared data dir. */
export async function satchelReaderFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<SatchelReader> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return createFileSatchelStore(resolveDataDir(env));
  const pool = createPgPool(pgOptions(env, url));
  const store = createPgSatchelStoreWith(pool);
  try {
    await store.migrate();
  } catch (err) {
    await pool.end().catch(() => undefined);
    throw err;
  }
  return store;
}

const holder = globalThis as { __ashenSatchel?: Promise<SatchelReader>; __ashenUsers?: Promise<UserStore>; __ashenAuth?: Promise<AuthService>; __ashenDirectory?: Promise<DirectoryService> };

/** Process-wide user store (survives Next dev module reloads). */
export function getUserStore(): Promise<UserStore> {
  holder.__ashenUsers ??= userStoreFromEnv();
  return holder.__ashenUsers;
}

/** Process-wide auth service for the web app. */
export function getAuthService(): Promise<AuthService> {
  holder.__ashenAuth ??= getUserStore().then((store) => createAuthService({ store, ticketSecret: ticketSecretFromEnv() }));
  return holder.__ashenAuth;
}

/** Process-wide world directory service for the web app. */
export function getDirectoryService(): Promise<DirectoryService> {
  holder.__ashenDirectory ??= Promise.all([getUserStore(), directoryStoreFromEnv()]).then(([users, directory]) => createDirectoryService({ users, directory }));
  return holder.__ashenDirectory;
}

/** Process-wide read-only satchel reader for the web app. */
export function getSatchelReader(): Promise<SatchelReader> {
  holder.__ashenSatchel ??= satchelReaderFromEnv();
  return holder.__ashenSatchel;
}
