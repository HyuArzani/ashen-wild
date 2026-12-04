import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WORLD_PAGE_SIZE, type AuthUser } from '@ashen/protocol';
import { rollIslandPlan } from '@ashen/worldgen';
import { CHECKPOINTS_SQL, DIRECTORY_SQL, ISLAND_COUNT_SQL, PRESENCE_STALE_MS, WorldCodeTakenError, createDirectoryService, createPgDirectoryStoreWith, createFileDirectoryStore, createFilePresenceStore, createFileUserStore, toAuthUser } from './index';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'ashen-dir-'));
  const users = createFileUserStore();
  let t = 1_700_000_000_000;
  const clock = { now: () => t, advance: (ms: number) => void (t += ms) };
  // the store stamps createdAt from the same injected clock, so ordering never depends on wall-clock milliseconds
  const directory = createFileDirectoryStore(dir, clock.now);
  const presence = createFilePresenceStore(dir);
  const service = createDirectoryService({ users, directory, now: clock.now });
  const newUser = async (name: string, isGuest = false): Promise<AuthUser> =>
    toAuthUser(await users.createUser({ email: isGuest ? null : `${name}@x.test`, passwordHash: null, displayName: name, characterId: 'rowan', isGuest }));
  const mk = async (user: AuthUser, name: string, extra: { maxPlayers?: number; visibility?: 'public' | 'private' } = {}) => {
    const res = await service.create(user, { name, maxPlayers: extra.maxPlayers ?? 4, visibility: extra.visibility ?? 'public' });
    if (!res.ok) throw new Error(res.message);
    clock.advance(1000);
    return res.world;
  };
  const ban = (worldId: string, userId: string): void => {
    const path = join(dir, 'members.json');
    const data = JSON.parse(readFileSync(path, 'utf8')) as { members: { worldId: string; userId: string; bannedAt: number | null }[] };
    for (const m of data.members) if (m.worldId === worldId && m.userId === userId) m.bannedAt = clock.now();
    writeFileSync(path, JSON.stringify(data));
  };
  return { dir, users, directory, presence, service, clock, newUser, mk, ban };
}

describe('world directory service', () => {
  it('refuses guest creates with guest_forbidden and lets guests join', async () => {
    const s = setup();
    const guest = await s.newUser('guest', true);
    const owner = await s.newUser('owner');
    expect(await s.service.create(guest, { name: 'x', maxPlayers: 2, visibility: 'public' })).toMatchObject({ ok: false, code: 'guest_forbidden' });
    const world = await s.mk(owner, 'Open');
    expect(await s.service.join(guest, world.id, { characterId: 'mira' })).toMatchObject({ ok: true, member: { characterId: 'mira' } });
  });

  it('never lists private worlds in all, shows the code only to the owner, and resolves it by lookup', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const other = await s.newUser('other');
    const priv = await s.mk(owner, 'Secret', { visibility: 'private' });
    expect(priv.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect((await s.service.list(other, { tab: 'all' })).worlds).toEqual([]);
    expect((await s.service.list(owner, { tab: 'all' })).worlds).toEqual([]);
    expect((await s.service.list(owner, { tab: 'mine' })).worlds[0]).toMatchObject({ id: priv.id, code: priv.code });
    const looked = await s.service.lookup(other, { code: priv.code as string });
    expect(looked).toMatchObject({ ok: true, world: { id: priv.id } });
    expect(looked.ok && looked.world.code).toBeUndefined();
    expect(await s.service.lookup(other, { code: 'AAAAAA' })).toMatchObject({ ok: false, code: 'world_not_found' });
  });

  it('checks the private code, keeps the first character, and lets members rejoin without the code', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const p = await s.newUser('p');
    const priv = await s.mk(owner, 'Secret', { visibility: 'private' });
    expect(await s.service.join(p, priv.id, { characterId: 'rowan' })).toMatchObject({ ok: false, code: 'bad_code' });
    expect(await s.service.join(p, priv.id, { characterId: 'rowan', code: 'AAAAAA' })).toMatchObject({ ok: false, code: 'bad_code' });
    expect(await s.service.join(p, priv.id, { characterId: 'rowan', code: priv.code as string })).toMatchObject({ ok: true, member: { characterId: 'rowan' } });
    expect(await s.service.join(p, priv.id, { characterId: 'mira' })).toMatchObject({ ok: true, member: { characterId: 'rowan' }, world: { characterId: 'rowan' } });
    expect(await s.service.join(p, 'missing', { characterId: 'rowan' })).toMatchObject({ ok: false, code: 'world_not_found' });
  });

  it('refuses banned members, but the ban check comes before the code', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const p = await s.newUser('p');
    const world = await s.mk(owner, 'W', { visibility: 'private' });
    await s.service.join(p, world.id, { characterId: 'rowan', code: world.code as string });
    s.ban(world.id, p.id);
    expect(await s.service.join(p, world.id, { characterId: 'rowan' })).toMatchObject({ ok: false, code: 'banned' });
    expect(await s.service.lookup(p, { code: world.code as string })).toMatchObject({ ok: false, code: 'banned' });
    expect((await s.service.list(p, { tab: 'mine' })).worlds).toEqual([]);
    expect((await s.service.list(owner, { tab: 'mine' })).worlds[0]?.members).toBe(1);
  });

  it('advisory cap: non-members are refused when online >= maxPlayers, members still pass', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const a = await s.newUser('a');
    const b = await s.newUser('b');
    const world = await s.mk(owner, 'Duo', { maxPlayers: 2 });
    await s.service.join(a, world.id, { characterId: 'rowan' });
    await s.presence.recordPresence(world.id, 2, s.clock.now());
    expect(await s.service.join(b, world.id, { characterId: 'rowan' })).toMatchObject({ ok: false, code: 'world_full' });
    expect(await s.service.join(a, world.id, { characterId: 'rowan' })).toMatchObject({ ok: true });
  });

  it('mine returns the checkpoint island, last played and character; all omits them', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const world = await s.mk(owner, 'Mine');
    const first = (await s.service.list(owner, { tab: 'mine' })).worlds[0];
    expect(first).toMatchObject({ checkpointIslandId: 'island_0', lastPlayedAt: null, characterId: 'rowan', ownerDisplayName: 'owner', objectives: null });
    await s.presence.touchPlayed(world.id, [owner.id], 1_700_000_500_000);
    expect((await s.service.list(owner, { tab: 'mine' })).worlds[0]?.lastPlayedAt).toBe(1_700_000_500_000);
    const inAll = (await s.service.list(owner, { tab: 'all' })).worlds[0];
    expect(inAll?.checkpointIslandId).toBeUndefined();
    expect(inAll?.characterId).toBeUndefined();
  });

  it('mine reports the checkpoint island the game server recorded, per member', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const a = await s.newUser('a');
    const world = await s.mk(owner, 'Spread');
    await s.service.join(a, world.id, { characterId: 'rowan' });
    await s.presence.recordCheckpoints(world.id, { [owner.id]: 'island_2' });
    expect((await s.service.list(owner, { tab: 'mine' })).worlds[0]?.checkpointIslandId).toBe('island_2');
    expect((await s.service.list(a, { tab: 'mine' })).worlds[0]?.checkpointIslandId).toBe('island_0');
    await s.presence.recordPresence(world.id, 1, s.clock.now());
    expect((await s.service.list(owner, { tab: 'mine' })).worlds[0]?.checkpointIslandId).toBe('island_2');
  });

  it('paginates with an opaque cursor and filters by name case-insensitively', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const creators = [owner, await s.newUser('c2'), await s.newUser('c3')];
    for (let i = 0; i < WORLD_PAGE_SIZE + 5; i += 1) await s.mk(creators[i % 3] as AuthUser, i % 2 ? `Ember ${i}` : `Ash ${i}`);
    const p1 = await s.service.list(owner, { tab: 'all' });
    expect(p1.worlds).toHaveLength(WORLD_PAGE_SIZE);
    expect(p1.nextCursor).not.toBeNull();
    const p2 = await s.service.list(owner, { tab: 'all', cursor: p1.nextCursor as string });
    expect(p2.worlds).toHaveLength(5);
    expect(p2.nextCursor).toBeNull();
    expect(new Set([...p1.worlds, ...p2.worlds].map((w) => w.id)).size).toBe(WORLD_PAGE_SIZE + 5);
    const filtered = await s.service.list(owner, { tab: 'all', q: 'EMBER' });
    expect(filtered.worlds.length).toBe(12);
    expect(filtered.worlds.every((w) => w.name.startsWith('Ember'))).toBe(true);
  });

  it('orders open-with-free-slots first, then full, then newest', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const oldOpen = await s.mk(owner, 'old open');
    const full = await s.mk(owner, 'full', { maxPlayers: 1 });
    const newOpen = await s.mk(owner, 'new open');
    await s.presence.recordPresence(full.id, 1, s.clock.now());
    const names = (await s.service.list(owner, { tab: 'all' })).worlds.map((w) => w.name);
    expect(names).toEqual([newOpen.name, oldOpen.name, 'full']);
  });

  it('worlds created in the same millisecond list in a deterministic order (world id breaks the tie)', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const made = [];
    for (let i = 0; i < 6; i += 1) made.push((await s.service.create(owner, { name: `tie ${i}`, maxPlayers: 4, visibility: 'public' }))); // clock not advanced
    const ids = made.map((m) => (m.ok ? m.world.id : ''));
    const listed = (await s.service.list(owner, { tab: 'all' })).worlds.map((w) => w.id);
    expect(listed).toEqual([...ids].sort((a, b) => a.localeCompare(b)));
  });

  it('the owner membership has a numeric joinedAt equal to the world createdAt, and a row without one reads back with that fallback', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const world = await s.mk(owner, 'J');
    const member = await s.directory.getMember(world.id, owner.id);
    expect(typeof member?.joinedAt).toBe('number');
    expect(member?.joinedAt).toBe(world.createdAt);
    // a members.json written by the 1126481 regression: joinedAt serialised away
    const path = join(s.dir, 'members.json');
    const data = JSON.parse(readFileSync(path, 'utf8')) as { members: Record<string, unknown>[] };
    for (const m of data.members) delete m.joinedAt;
    writeFileSync(path, JSON.stringify(data));
    expect((await s.directory.getMember(world.id, owner.id))?.joinedAt).toBe(world.createdAt);
  });

  it('presence older than 30 s counts as 0 online', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const world = await s.mk(owner, 'P');
    await s.presence.recordPresence(world.id, 3, s.clock.now());
    expect((await s.service.list(owner, { tab: 'all' })).worlds[0]?.online).toBe(3);
    s.clock.advance(PRESENCE_STALE_MS - 1);
    expect((await s.service.list(owner, { tab: 'all' })).worlds[0]?.online).toBe(3);
    s.clock.advance(1);
    expect((await s.service.list(owner, { tab: 'all' })).worlds[0]?.online).toBe(0);
    await s.presence.recordPresence(world.id, 2, s.clock.now());
    await s.presence.clearPresence(world.id);
    expect((await s.service.list(owner, { tab: 'all' })).worlds[0]?.online).toBe(0);
  });

  it('rate limits: 10 creations per account per day and 20 lookups per 10 minutes', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    for (let i = 0; i < 10; i += 1) await s.mk(owner, `w${i}`);
    expect(await s.service.create(owner, { name: 'one more', maxPlayers: 1, visibility: 'public' })).toMatchObject({ ok: false, code: 'rate_limited' });
    for (let i = 0; i < 20; i += 1) await s.service.lookup(owner, { code: 'AAAAAA' });
    expect(await s.service.lookup(owner, { code: 'AAAAAA' })).toMatchObject({ ok: false, code: 'rate_limited' });
  });

  it('keeps the embedded directory SQL identical to the migration file', () => {
    expect(readFileSync(new URL('../../../apps/game-server/sql/003_directory.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(DIRECTORY_SQL.replace(/\r\n/g, '\n'));
    expect(readFileSync(new URL('../../../apps/game-server/sql/004_checkpoints.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(CHECKPOINTS_SQL.replace(/\r\n/g, '\n'));
    expect(readFileSync(new URL('../../../apps/game-server/sql/006_island_count.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')).toBe(ISLAND_COUNT_SQL.replace(/\r\n/g, '\n'));
  });

  it('M13: stores island_count rolled from the seed at creation and exposes it as islandCount', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const created = await s.service.create(owner, { name: `seeded ${seed}`, maxPlayers: 2, visibility: 'public', seed });
      expect(created.ok && created.world.islandCount).toBe(rollIslandPlan(seed).length);
    }
    const listed = await s.service.list(owner, { tab: 'all' });
    expect(listed.worlds.every((w) => w.islandCount !== undefined && w.islandCount >= 3 && w.islandCount <= 5)).toBe(true);
  });

  it('M13: a directory row written before the archipelago reads as a two-island world', async () => {
    const s = setup();
    const owner = await s.newUser('owner');
    const world = await s.mk(owner, 'Old');
    const path = join(s.dir, 'worlds.json');
    const data = JSON.parse(readFileSync(path, 'utf8')) as { worlds: Record<string, unknown>[] };
    for (const w of data.worlds) delete w.islandCount;
    writeFileSync(path, JSON.stringify(data));
    expect((await s.service.list(owner, { tab: 'mine' })).worlds.find((w) => w.id === world.id)?.islandCount).toBe(2);
  });
});

describe('postgres directory store (fake db)', () => {
  const fake = () => {
    const sql: string[] = [];
    return { sql, db: { async query(text: string) { sql.push(text); return { rows: [] as Record<string, unknown>[] }; }, async end() {} } };
  };
  it('migrates accounts then directory, and maps a duplicate code to WorldCodeTakenError', async () => {
    const { sql, db } = fake();
    await createPgDirectoryStoreWith(db, 't').migrate();
    expect(sql[0]).toMatch(/ashen_users/);
    expect(sql[1]).toMatch(/ashen_world_members/);
    expect(sql.at(-1)).toMatch(/island_count/);
    const dup = { async query() { throw Object.assign(new Error('dup'), { code: '23505' }); }, async end() {} };
    await expect(
      createPgDirectoryStoreWith(dup, 't').createWorld({ name: 'n', ownerUserId: 'u', seed: 1, maxPlayers: 1, visibility: 'private', code: 'ABCDEF', generatorVersion: 1, schemaVersion: 1, islandCount: 3, ownerCharacterId: 'rowan' }),
    ).rejects.toBeInstanceOf(WorldCodeTakenError);
  });
  it('lists with the free-slot ordering and the name filter bound as parameters', async () => {
    const { sql, db } = fake();
    await createPgDirectoryStoreWith(db, 't').listEntries({ tab: 'all', userId: 'u', q: 'ash', now: 1, limit: 20 });
    expect(sql[0]).toMatch(/visibility = 'public'/);
    expect(sql[0]).toMatch(/online < max_players/);
  });
});
