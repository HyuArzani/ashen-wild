import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateWorldSave, type WorldSave } from '@ashen/protocol';
import { createPgWorldStore, createPgWorldStoreWith, parseSslMode, redactUrl, sslOption, stripSslParams, type Queryable } from './pg-store';

const fixture = (): WorldSave => {
  const raw: unknown = JSON.parse(readFileSync(new URL('../../../packages/protocol/src/fixtures/world-save-v1.json', import.meta.url), 'utf8'));
  const migrated = migrateWorldSave(raw);
  if (!migrated.ok) throw new Error(migrated.error);
  return migrated.save;
};

/** In-memory stand-in for the two statements the store issues; records every query. */
function fakeDb(): Queryable & { sql: string[]; rows: Map<string, unknown>; ended: boolean } {
  const rows = new Map<string, unknown>();
  const db = {
    sql: [] as string[],
    rows,
    ended: false,
    async query(text: string, values: readonly unknown[] = []) {
      db.sql.push(text);
      if (/^\s*insert into ashen_worlds/i.test(text)) {
        rows.set(String(values[0]), JSON.parse(String(values[4])));
        return { rows: [] };
      }
      if (/^\s*select data from ashen_worlds/i.test(text)) {
        const data = rows.get(String(values[0]));
        return { rows: data === undefined ? [] : [{ data }] };
      }
      return { rows: [] };
    },
    async end() {
      db.ended = true;
    },
  };
  return db;
}

describe('postgres world store', () => {
  it('creates the table idempotently with row level security for Supabase', async () => {
    const db = fakeDb();
    await createPgWorldStoreWith(db, 'test').migrate();
    expect(db.sql[0]).toMatch(/create table if not exists ashen_worlds/i);
    expect(db.sql[0]).toMatch(/enable row level security/i);
    expect(db.sql[0]).toMatch(/create table if not exists ashen_users/i);
    expect(db.sql[0]).toMatch(/create table if not exists ashen_sessions/i);
  });

  it('round-trips a save through upsert and load, keyed by template and seed', async () => {
    const db = fakeDb();
    const store = createPgWorldStoreWith(db, 'test');
    const save = fixture();
    expect(await store.load('hearth_isle', 12345)).toBeNull();
    await store.save('hearth_isle', 12345, save);
    await store.save('hearth_isle', 12345, save);
    expect(db.rows.size).toBe(1);
    expect([...db.rows.keys()]).toEqual(['world_hearth_isle_12345']);
    expect(await store.load('hearth_isle', 12345)).toEqual(save);
    expect(await store.load('hearth_isle', 999)).toBeNull();
  });

  it('treats an unreadable stored document as no save instead of crashing the room', async () => {
    const db = fakeDb();
    db.rows.set('world_hearth_isle_1', { not: 'a save' });
    expect(await createPgWorldStoreWith(db, 'test').load('hearth_isle', 1)).toBeNull();
  });

  it('closes its pool once', async () => {
    const db = fakeDb();
    const store = createPgWorldStoreWith(db, 'test');
    await store.close();
    await store.close();
    expect(db.ended).toBe(true);
  });
});

describe('connection settings', () => {
  it('maps DATABASE_SSL values', () => {
    expect(parseSslMode(undefined)).toBe('disable');
    expect(parseSslMode('disable')).toBe('disable');
    expect(parseSslMode('require')).toBe('require');
    expect(parseSslMode('true')).toBe('require');
    expect(parseSslMode('verify-full')).toBe('verify');
    expect(sslOption('disable')).toBe(false);
    expect(sslOption('require')).toEqual({ rejectUnauthorized: false });
    expect(sslOption('verify', 'CA')).toEqual({ rejectUnauthorized: true, ca: 'CA' });
  });

  it('strips sslmode from the URL so DATABASE_SSL decides, and redacts passwords for logs', () => {
    const url = 'postgresql://postgres.abc:s3cret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require&application_name=ashen';
    const stripped = stripSslParams(url);
    expect(stripped).not.toContain('sslmode');
    expect(stripped).toContain('application_name=ashen');
    expect(redactUrl(url)).not.toContain('s3cret');
    expect(redactUrl(url)).toContain('pooler.supabase.com');
  });
});

/** Runs against a real database only when TEST_DATABASE_URL is set (e.g. the compose `db` service or a Supabase branch). */
describe.skipIf(!process.env.TEST_DATABASE_URL)('postgres world store (live)', () => {
  it('migrates, saves, reloads and updates a world', async () => {
    const store = await createPgWorldStore({ connectionString: process.env.TEST_DATABASE_URL ?? '', ssl: parseSslMode(process.env.TEST_DATABASE_SSL) });
    try {
      const seed = 900_000 + Math.floor(Math.random() * 99_999);
      const save = fixture();
      await store.save('hearth_isle', seed, save);
      expect(await store.load('hearth_isle', seed)).toEqual(save);
      const updated: WorldSave = { ...save, world: { ...save.world, name: 'updated' } };
      await store.save('hearth_isle', seed, updated);
      expect((await store.load('hearth_isle', seed))?.world.name).toBe('updated');
    } finally {
      await store.close();
    }
  });
});
