import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createAuthService, type AuthService } from './service';
import { createFileUserStore } from './file-store';
import { createPgUserStore } from './pg-store';
import type { UserStore } from './store';
import { ticketSecretFromEnv } from './ticket';

export * from './ticket';
export * from './crypto';
export * from './limiter';
export * from './service';
export * from './store';
export * from './directory-store';
export * from './file-store';
export * from './pg-store';
export * from './schema';

/** Postgres when DATABASE_URL is set, else JSON files under ASHEN_DATA_DIR (default ./.ashen-data). */
export async function userStoreFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<UserStore> {
  const url = env.DATABASE_URL?.trim();
  if (!url) return createFileUserStore(env.ASHEN_DATA_DIR ?? join(process.cwd(), '.ashen-data'));
  const mode = (env.DATABASE_SSL ?? '').trim().toLowerCase();
  const caPath = env.DATABASE_CA_CERT?.trim();
  return createPgUserStore({
    connectionString: url,
    ssl: mode === '' || mode === 'disable' || mode === 'false' || mode === 'off' ? 'disable' : mode.startsWith('verify') ? 'verify' : 'require',
    caCert: caPath ? readFileSync(caPath, 'utf8') : undefined,
    maxConnections: env.DATABASE_POOL_MAX ? Number(env.DATABASE_POOL_MAX) : undefined,
  });
}

const holder = globalThis as { __ashenUsers?: Promise<UserStore>; __ashenAuth?: Promise<AuthService> };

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
