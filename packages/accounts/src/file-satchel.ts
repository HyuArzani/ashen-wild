import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { renameWithRetry } from './atomic-rename';
import { join } from 'node:path';
import { SatchelStackSchema, SatchelSlotsSchema, emptySatchelSlots, type SatchelSlots } from '@ashen/game-core';
import { z } from 'zod';
import { TRANSFER_HISTORY_KEPT, type BeginTransferInput, type BeginTransferResult, type SatchelStore, type TransferRecord } from './satchel-store';

const RecordSchema = z.object({
  key: z.string(),
  userId: z.string(),
  worldId: z.string(),
  direction: z.enum(['pack', 'unpack']),
  satchelSlot: z.number().int().min(0).max(3),
  stack: SatchelStackSchema,
  state: z.enum(['prepared', 'committed', 'aborted']),
  createdAt: z.number(),
  resolvedAt: z.number().nullable(),
});
const FileSchema = z.object({ slots: SatchelSlotsSchema, transfers: z.array(RecordSchema) });
type FileShape = z.infer<typeof FileSchema>;

/**
 * JSON-file satchel store: `<dir>/satchels/<userId>.json` holds `{ slots, transfers }`, so a
 * slot change and the transfer state change are one atomic rename (see satchel-store.ts).
 * Reads hit the disk every call (the web app reads what the game server writes). Every
 * mutating method is one synchronous read-modify-write, so within a process two callers
 * never interleave. An unreadable or invalid file THROWS: treating it as empty would let the
 * next write erase a player's items.
 */
export function createFileSatchelStore(dir: string): SatchelStore {
  const root = join(dir, 'satchels');
  mkdirSync(root, { recursive: true });
  const pathFor = (userId: string): string => join(root, `${encodeURIComponent(userId)}.json`);
  const load = (userId: string): FileShape => {
    let text: string;
    try {
      text = readFileSync(pathFor(userId), 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { slots: emptySatchelSlots(), transfers: [] };
      throw err;
    }
    return FileSchema.parse(JSON.parse(text));
  };
  const persist = (userId: string, data: FileShape): void => {
    const resolved = data.transfers.filter((t) => t.state !== 'prepared');
    const drop = new Set(resolved.slice(0, Math.max(0, resolved.length - TRANSFER_HISTORY_KEPT)));
    const pruned = { ...data, transfers: data.transfers.filter((t) => !drop.has(t)) };
    const path = pathFor(userId);
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(pruned), { mode: 0o600 });
    renameWithRetry(tmp, path);
  };
  const find = (data: FileShape, key: string): TransferRecord | undefined => data.transfers.find((t) => t.key === key);

  return {
    label: `satchels ${root}`,
    async readSatchel(userId) {
      return load(userId).slots;
    },
    async findTransfer(userId, key) {
      const r = find(load(userId), key);
      return r ? structuredClone(r) : null;
    },
    async listPending(filter) {
      const out: TransferRecord[] = [];
      const users = filter?.userId ? [encodeURIComponent(filter.userId)] : readdirSync(root).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
      for (const enc of users) {
        let data: FileShape;
        try {
          data = load(decodeURIComponent(enc));
        } catch (err) {
          if (filter?.userId) throw err;
          console.error(`satchel file ${enc} unreadable:`, err instanceof Error ? err.message : err);
          continue;
        }
        for (const t of data.transfers) if (t.state === 'prepared' && (!filter?.worldId || t.worldId === filter.worldId)) out.push(structuredClone(t));
      }
      return out.sort((a, b) => a.createdAt - b.createdAt);
    },
    async beginTransfer(input: BeginTransferInput): Promise<BeginTransferResult> {
      const data = load(input.userId);
      const existing = find(data, input.key);
      if (existing) {
        const sameSlot = input.satchelSlot === null || input.satchelSlot === existing.satchelSlot;
        return existing.worldId === input.worldId && existing.direction === input.direction && sameSlot ? { kind: 'replay', record: structuredClone(existing) } : { kind: 'key_reused' };
      }
      const pending = data.transfers.find((t) => t.state === 'prepared');
      if (pending) return { kind: 'pending', key: pending.key };
      let slot: number;
      let stack;
      if (input.direction === 'pack') {
        slot = input.satchelSlot ?? data.slots.findIndex((s) => s === null);
        if (slot < 0 || data.slots[slot] !== null) return { kind: 'full' };
        stack = input.stack;
      } else {
        slot = input.satchelSlot;
        const held = data.slots[slot];
        if (!held) return { kind: 'empty' };
        stack = held;
      }
      const record: TransferRecord = { key: input.key, userId: input.userId, worldId: input.worldId, direction: input.direction, satchelSlot: slot, stack: structuredClone(stack), state: 'prepared', createdAt: input.now, resolvedAt: null };
      data.transfers.push(record);
      persist(input.userId, data);
      return { kind: 'begun', record: structuredClone(record) };
    },
    async commitTransfer(userId, key, now) {
      const data = load(userId);
      const rec = find(data, key);
      if (!rec) throw new Error(`no transfer ${key}`);
      if (rec.state === 'aborted') throw new Error(`transfer ${key} was aborted`);
      if (rec.state === 'prepared') {
        const slots: SatchelSlots = [...data.slots];
        if (rec.direction === 'pack') {
          if (slots[rec.satchelSlot] !== null) throw new Error(`satchel slot ${rec.satchelSlot} is occupied`);
          slots[rec.satchelSlot] = structuredClone(rec.stack);
        } else slots[rec.satchelSlot] = null;
        data.slots = slots;
        rec.state = 'committed';
        rec.resolvedAt = now;
        persist(userId, data);
      }
      return { slots: data.slots, transfer: { key: rec.key, direction: rec.direction, satchelSlot: rec.satchelSlot, stack: structuredClone(rec.stack) } };
    },
    async abortTransfer(userId, key, now) {
      const data = load(userId);
      const rec = find(data, key);
      if (!rec) throw new Error(`no transfer ${key}`);
      if (rec.state === 'committed') throw new Error(`transfer ${key} is committed`);
      if (rec.state === 'prepared') {
        rec.state = 'aborted';
        rec.resolvedAt = now;
        persist(userId, data);
      }
    },
    async close() {},
  };
}
