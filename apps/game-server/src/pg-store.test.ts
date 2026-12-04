import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPgDirectoryStore, createPgUserStore } from '@ashen/accounts';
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
      if (/^\s*insert into ashen_world_saves/i.test(text)) {
        rows.set(String(values[0]), JSON.parse(String(values[2])));
        return { rows: [] };
      }
      if (/^\s*select data from ashen_world_saves/i.test(text)) {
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
    expect(db.sql[0]).toMatch(/create table if not exists ashen_world_saves/i);
    expect(db.sql[0]).toMatch(/create table if not exists ashen_room_presence/i);
    expect(db.sql[0]).toMatch(/enable row level security/i);
    expect(db.sql[0]).toMatch(/create table if not exists ashen_users/i);
    expect(db.sql[0]).toMatch(/create table if not exists ashen_sessions/i);
  });

  it('round-trips a save through upsert and load, keyed by world id', async () => {
    const db = fakeDb();
    const store = createPgWorldStoreWith(db, 'test');
    const save = fixture();
    expect(await store.load('w-1')).toBeNull();
    await store.save('w-1', save);
    await store.save('w-1', save);
    expect(db.rows.size).toBe(1);
    expect([...db.rows.keys()]).toEqual(['w-1']);
    expect(await store.load('w-1')).toEqual(save);
    expect(await store.load('w-2')).toBeNull();
  });

  it('treats an unreadable stored document as no save instead of crashing the room', async () => {
    const db = fakeDb();
    db.rows.set('w-1', { not: 'a save' });
    expect(await createPgWorldStoreWith(db, 'test').load('w-1')).toBeNull();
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
  it('migrates, creates a world, saves, reloads and updates its save', async () => {
    const connectionString = process.env.TEST_DATABASE_URL ?? '';
    const ssl = parseSslMode(process.env.TEST_DATABASE_SSL);
    const store = await createPgWorldStore({ connectionString, ssl });
    const directory = await createPgDirectoryStore({ connectionString, ssl });
    const users = await createPgUserStore({ connectionString, ssl });
    try {
      const owner = await users.createUser({ email: `live-${Date.now()}@x.test`, passwordHash: null, displayName: 'Live', characterId: 'rowan', isGuest: false });
      const world = await directory.createWorld({ name: 'live', ownerUserId: owner.id, seed: 5, maxPlayers: 2, visibility: 'private', code: 'ABCDEF', generatorVersion: 1, schemaVersion: 1, islandCount: 3, ownerCharacterId: 'rowan' });
      expect((await directory.getEntry(world.id, owner.id, Date.now()))?.members).toBe(1);
      const save = fixture();
      await store.save(world.id, save);
      expect(await store.load(world.id)).toEqual(save);
      const updated: WorldSave = { ...save, world: { ...save.world, name: 'updated' } };
      await store.save(world.id, updated);
      expect((await store.load(world.id))?.world.name).toBe('updated');
    } finally {
      await store.close();
      await directory.close();
      await users.close();
    }
  });
});
