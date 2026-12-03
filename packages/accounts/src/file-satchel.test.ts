import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createFileSatchelStore } from './file-satchel';
import { TRANSFER_HISTORY_KEPT } from './satchel-store';

const axe = { itemId: 'reinforced_axe', quantity: 1, durability: 61 };
const dirs: string[] = [];
const fresh = () => {
  const d = mkdtempSync(join(tmpdir(), 'ashen-satchel-store-'));
  dirs.push(d);
  return { d, store: createFileSatchelStore(d) };
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const pack = (key: string, over: Record<string, unknown> = {}) => ({ key, userId: 'u1', worldId: 'w1', direction: 'pack' as const, satchelSlot: null, stack: axe, now: 1, ...over });

describe('file satchel store', () => {
  it('begin does not change the slots; commit applies them atomically with the row; stack keeps durability', async () => {
    const { store } = fresh();
    expect((await store.readSatchel('u1')).every((s) => s === null)).toBe(true);
    const b = await store.beginTransfer(pack('k1'));
    expect(b).toMatchObject({ kind: 'begun', record: { satchelSlot: 0, state: 'prepared', stack: axe } });
    expect((await store.readSatchel('u1'))[0]).toBeNull();
    expect(await store.listPending()).toHaveLength(1);
    const done = await store.commitTransfer('u1', 'k1', 2);
    expect(done.slots[0]).toEqual(axe);
    expect(done.transfer).toMatchObject({ key: 'k1', direction: 'pack', satchelSlot: 0 });
    expect(await store.listPending()).toHaveLength(0);
    // idempotent commit
    expect((await store.commitTransfer('u1', 'k1', 3)).slots[0]).toEqual(axe);
  });

  it('refuses a second prepared row, a reused key, a full satchel and an empty slot; replays a known key', async () => {
    const { store } = fresh();
    await store.beginTransfer(pack('k1'));
    expect(await store.beginTransfer(pack('k2'))).toEqual({ kind: 'pending', key: 'k1' });
    expect((await store.beginTransfer(pack('k1'))).kind).toBe('replay');
    expect((await store.beginTransfer(pack('k1', { worldId: 'w2' }))).kind).toBe('key_reused');
    expect((await store.beginTransfer(pack('k1', { satchelSlot: 2 }))).kind).toBe('key_reused');
    await store.commitTransfer('u1', 'k1', 2);
    expect((await store.beginTransfer(pack('k3', { satchelSlot: 0 }))).kind).toBe('full');
    expect((await store.beginTransfer({ key: 'k4', userId: 'u1', worldId: 'w1', direction: 'unpack', satchelSlot: 3, now: 3 })).kind).toBe('empty');
    const un = await store.beginTransfer({ key: 'k5', userId: 'u1', worldId: 'w9', direction: 'unpack', satchelSlot: 0, now: 3 });
    expect(un).toMatchObject({ kind: 'begun', record: { stack: axe } }); // the store, not the caller, supplies the stack
  });

  it('abort leaves the satchel untouched, is idempotent, and cannot follow a commit; commit cannot follow an abort', async () => {
    const { store } = fresh();
    await store.beginTransfer(pack('k1'));
    await store.abortTransfer('u1', 'k1', 2);
    await store.abortTransfer('u1', 'k1', 3);
    expect((await store.readSatchel('u1')).every((s) => s === null)).toBe(true);
    await expect(store.commitTransfer('u1', 'k1', 4)).rejects.toThrow(/aborted/);
    await store.beginTransfer(pack('k2'));
    await store.commitTransfer('u1', 'k2', 5);
    await expect(store.abortTransfer('u1', 'k2', 6)).rejects.toThrow(/committed/);
  });

  it('one pending transfer per user does not block another user; a pending row survives a reopen', async () => {
    const { d, store } = fresh();
    await store.beginTransfer(pack('k1'));
    expect((await store.beginTransfer(pack('k1', { userId: 'u2' }))).kind).toBe('begun');
    expect(await createFileSatchelStore(d).listPending({ userId: 'u1' })).toHaveLength(1);
    expect(await createFileSatchelStore(d).listPending({ worldId: 'nope' })).toHaveLength(0);
  });

  it('keeps the newest TRANSFER_HISTORY_KEPT resolved rows and never prunes a prepared one', async () => {
    const { store } = fresh();
    for (let i = 0; i < TRANSFER_HISTORY_KEPT + 5; i += 1) {
      await store.beginTransfer(pack(`k${i}`, { satchelSlot: 0 }));
      await store.commitTransfer('u1', `k${i}`, i);
      await store.beginTransfer({ key: `u${i}`, userId: 'u1', worldId: 'w1', direction: 'unpack', satchelSlot: 0, now: i });
      await store.commitTransfer('u1', `u${i}`, i);
    }
    await store.beginTransfer(pack('last'));
    expect(await store.findTransfer('u1', 'k0')).toBeNull();
    expect(await store.findTransfer('u1', `u${TRANSFER_HISTORY_KEPT + 4}`)).not.toBeNull();
    expect((await store.listPending()).map((r) => r.key)).toEqual(['last']);
  });

  it('an unreadable file throws instead of reading as an empty satchel, and no tmp file is left behind', async () => {
    const { d, store } = fresh();
    await store.beginTransfer(pack('k1'));
    expect(readdirSync(join(d, 'satchels')).filter((f) => f.endsWith('.tmp'))).toHaveLength(0);
    writeFileSync(join(d, 'satchels', 'u1.json'), '{ not json');
    await expect(store.readSatchel('u1')).rejects.toThrow();
    await expect(store.beginTransfer(pack('k2'))).rejects.toThrow();
  });
});
