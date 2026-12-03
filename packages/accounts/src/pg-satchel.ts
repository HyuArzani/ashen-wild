import type pg from 'pg';
import { emptySatchelSlots, SatchelStackSchema, type SatchelSlots, type SatchelStack } from '@ashen/game-core';
import { SATCHEL_SQL } from './schema';
import type { BeginTransferInput, BeginTransferResult, SatchelStore, TransferRecord } from './satchel-store';
import type { Queryable } from './pg-store';

/** A pool that can hand out one client for a transaction (`pg.Pool` does). */
export interface TxCapable extends Queryable {
  connect(): Promise<Pick<pg.PoolClient, 'query' | 'release'>>;
}

const asStack = (v: unknown): SatchelStack => SatchelStackSchema.parse(typeof v === 'string' ? JSON.parse(v) : v);

const COLS = "user_id, key, world_id, direction, satchel_slot, stack, state, extract(epoch from created_at) * 1000 as created_ms, extract(epoch from resolved_at) * 1000 as resolved_ms";
const toRecord = (r: Record<string, unknown>): TransferRecord => ({
  key: r.key as string,
  userId: r.user_id as string,
  worldId: r.world_id as string,
  direction: r.direction as 'pack' | 'unpack',
  satchelSlot: Number(r.satchel_slot),
  stack: asStack(r.stack),
  state: r.state as TransferRecord['state'],
  createdAt: Number(r.created_ms),
  resolvedAt: r.resolved_ms === null || r.resolved_ms === undefined ? null : Number(r.resolved_ms),
});

/**
 * Postgres satchel store. Same protocol as the file store: begin, commit and
 * abort are each one transaction that first locks the user's transfer rows
 * (`select ... for update` on the user row of ashen_users); the partial unique
 * index on (user_id) where state = 'prepared' is the backstop for one pending
 * transfer per account. NOT exercised against a real database on the dev machine.
 */
export function createPgSatchelStoreWith(db: TxCapable, label = 'satchels postgres'): SatchelStore & { migrate(): Promise<void> } {
  const tx = async <T>(userId: string, fn: (q: (text: string, values?: readonly unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>): Promise<T> => {
    const client = await db.connect();
    const q = async (text: string, values: readonly unknown[] = []): Promise<Record<string, unknown>[]> => (await client.query(text, [...values])).rows as Record<string, unknown>[];
    try {
      await q('begin');
      await q('select user_id from ashen_users where user_id = $1 for update', [userId]);
      const result = await fn(q);
      await q('commit');
      return result;
    } catch (err) {
      await q('rollback').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  };
  const slotsOf = (rows: Record<string, unknown>[]): SatchelSlots => {
    const slots = emptySatchelSlots();
    for (const r of rows) slots[Number(r.slot)] = asStack(r.stack);
    return slots;
  };
  const readSlots = async (q: (t: string, v?: readonly unknown[]) => Promise<Record<string, unknown>[]>, userId: string): Promise<SatchelSlots> =>
    slotsOf(await q('select slot, stack from ashen_satchels where user_id = $1', [userId]));

  return {
    label,
    async migrate() {
      await db.query(SATCHEL_SQL);
    },
    async readSatchel(userId) {
      return slotsOf((await db.query('select slot, stack from ashen_satchels where user_id = $1', [userId])).rows);
    },
    async findTransfer(userId, key) {
      const r = (await db.query(`select ${COLS} from ashen_satchel_transfers where user_id = $1 and key = $2`, [userId, key])).rows[0];
      return r ? toRecord(r) : null;
    },
    async listPending(filter) {
      const rows = (
        await db.query(`select ${COLS} from ashen_satchel_transfers where state = 'prepared' and ($1::text is null or world_id = $1) and ($2::text is null or user_id = $2) order by created_at`, [filter?.worldId ?? null, filter?.userId ?? null])
      ).rows;
      return rows.map(toRecord);
    },
    beginTransfer: (input: BeginTransferInput) =>
      tx(input.userId, async (q): Promise<BeginTransferResult> => {
        const existing = (await q(`select ${COLS} from ashen_satchel_transfers where user_id = $1 and key = $2`, [input.userId, input.key]))[0];
        if (existing) {
          const rec = toRecord(existing);
          const sameSlot = input.satchelSlot === null || input.satchelSlot === rec.satchelSlot;
          return rec.worldId === input.worldId && rec.direction === input.direction && sameSlot ? { kind: 'replay', record: rec } : { kind: 'key_reused' };
        }
        const pending = (await q("select key from ashen_satchel_transfers where user_id = $1 and state = 'prepared'", [input.userId]))[0];
        if (pending) return { kind: 'pending', key: pending.key as string };
        const slots = await readSlots(q, input.userId);
        let slot: number;
        let stack: SatchelStack;
        if (input.direction === 'pack') {
          slot = input.satchelSlot ?? slots.findIndex((s) => s === null);
          if (slot < 0 || slots[slot] !== null) return { kind: 'full' };
          stack = input.stack;
        } else {
          slot = input.satchelSlot;
          const held = slots[slot];
          if (!held) return { kind: 'empty' };
          stack = held;
        }
        const rows = await q(
          `insert into ashen_satchel_transfers (user_id, key, world_id, direction, satchel_slot, stack, state, created_at) values ($1, $2, $3, $4, $5, $6::jsonb, 'prepared', to_timestamp($7 / 1000.0)) returning ${COLS}`,
          [input.userId, input.key, input.worldId, input.direction, slot, JSON.stringify(stack), input.now],
        );
        return { kind: 'begun', record: toRecord(rows[0] as Record<string, unknown>) };
      }),
    commitTransfer: (userId, key, now) =>
      tx(userId, async (q) => {
        const row = (await q(`select ${COLS} from ashen_satchel_transfers where user_id = $1 and key = $2`, [userId, key]))[0];
        if (!row) throw new Error(`no transfer ${key}`);
        const rec = toRecord(row);
        if (rec.state === 'aborted') throw new Error(`transfer ${key} was aborted`);
        if (rec.state === 'prepared') {
          if (rec.direction === 'pack') await q('insert into ashen_satchels (user_id, slot, stack) values ($1, $2, $3::jsonb)', [userId, rec.satchelSlot, JSON.stringify(rec.stack)]);
          else await q('delete from ashen_satchels where user_id = $1 and slot = $2', [userId, rec.satchelSlot]);
          await q("update ashen_satchel_transfers set state = 'committed', resolved_at = to_timestamp($3 / 1000.0) where user_id = $1 and key = $2", [userId, key, now]);
        }
        return { slots: await readSlots(q, userId), transfer: { key: rec.key, direction: rec.direction, satchelSlot: rec.satchelSlot, stack: rec.stack } };
      }),
    abortTransfer: (userId, key, now) =>
      tx(userId, async (q) => {
        const row = (await q('select state from ashen_satchel_transfers where user_id = $1 and key = $2', [userId, key]))[0];
        if (!row) throw new Error(`no transfer ${key}`);
        if (row.state === 'committed') throw new Error(`transfer ${key} is committed`);
        if (row.state === 'prepared') await q("update ashen_satchel_transfers set state = 'aborted', resolved_at = to_timestamp($3 / 1000.0) where user_id = $1 and key = $2", [userId, key, now]);
      }),
    async close() {},
  };
}
