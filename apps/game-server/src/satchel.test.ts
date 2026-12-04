import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createInventory, tileCenter, type SimPlayer } from '@ashen/game-core';
import { ITEM_BY_ID } from '@ashen/game-data';
import { PROTOCOL_VERSION, TRANSFER_KEYS_KEPT, type ClientMessage, type PlayerCommand, type ServerMessage, type WorldSave } from '@ashen/protocol';
import { createFileDirectoryStore, createFileSatchelStore, signTicket, type DirectoryStore, type WorldRecord } from '@ashen/accounts';
import type { Room, TransferStep } from './room';
import { startServer, type RunningServer, type ServerOptions } from './server';

type Welcome = Extract<ServerMessage, { type: 'server:welcome' }>;
type Ack = Extract<ServerMessage, { type: 'server:ack' }>;
type SatchelMsg = Extract<ServerMessage, { type: 'server:satchel' }>;
type DistributiveOmit<T, K extends string> = T extends unknown ? Omit<T, K> : never;
type CommandInput = PlayerCommand extends infer C ? (C extends PlayerCommand ? Omit<C, 'commandId' | 'sequence'> : never) : never;

class Client {
  readonly all: ServerMessage[] = [];
  private sequence = 0;
  closed = false;
  private constructor(readonly ws: WebSocket) {
    ws.on('message', (raw) => this.all.push(JSON.parse(String(raw)) as ServerMessage));
    ws.on('close', () => {
      this.closed = true;
    });
  }
  static connect(port: number): Promise<Client> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      ws.once('open', () => resolve(new Client(ws)));
      ws.once('error', reject);
    });
  }
  send(msg: DistributiveOmit<ClientMessage, 'v'>): void {
    this.ws.send(JSON.stringify({ v: PROTOCOL_VERSION, ...msg }));
  }
  async until<T extends ServerMessage>(find: () => T | undefined, ms = 4000): Promise<T> {
    const end = Date.now() + ms;
    for (;;) {
      const hit = find();
      if (hit) return hit;
      if (Date.now() > end) throw new Error(`timed out; last: ${this.all.slice(-4).map((m) => m.type).join(',')}`);
      await sleep(5);
    }
  }
  /** Sends a satchel command (the commandId is the key) and waits for its ack. */
  async cmd(input: CommandInput, commandId: string = randomUUID()): Promise<{ ack: Ack['result']; id: string; satchel: SatchelMsg | undefined; order: 'satchel-first' | 'none' | 'ack-first' }> {
    const sequence = this.sequence;
    this.sequence += 1;
    const from = this.all.length;
    this.send({ type: 'client:command', command: { ...input, commandId, sequence } as PlayerCommand });
    const ack = await this.until(() => this.all.slice(from).find((m): m is Ack => m.type === 'server:ack' && m.sequence === sequence));
    const slice = this.all.slice(from);
    const satchel = slice.find((m): m is SatchelMsg => m.type === 'server:satchel');
    const order = !satchel ? 'none' : slice.indexOf(satchel) < slice.indexOf(ack) ? 'satchel-first' : 'ack-first';
    return { ack: ack.result, id: commandId, satchel, order };
  }
  close(): void {
    this.ws.terminate();
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const SECRET = 'test-ticket-secret-at-least-32-characters-long';
const ticketFor = (userId: string): string => signTicket({ userId, displayName: userId, characterId: 'rowan', isGuest: false }, SECRET, Date.now()).ticket;
const pack = (slot: number, satchelSlot: number | null = null): CommandInput => ({ type: 'satchel:pack', payload: { source: { kind: 'inventory', slot }, satchelSlot } });
const unpack = (satchelSlot: number): CommandInput => ({ type: 'satchel:unpack', payload: { satchelSlot } });
const total = (p: SimPlayer, itemId: string): number => p.inventory.slots.reduce((n, s) => n + (s?.itemId === itemId ? s.quantity : 0), 0) + (['main_hand', 'body'] as const).reduce((n, e) => n + (p.equipment[e]?.itemId === itemId ? p.equipment[e].quantity : 0), 0);
const AXE = 'reinforced_axe';

describe('M12 satchel (real file store, real sockets)', () => {
  const servers: RunningServer[] = [];
  const clients: Client[] = [];
  const dirs: string[] = [];

  const mkdir = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'ashen-satchel-'));
    dirs.push(d);
    return d;
  };
  const boot = async (dataDir: string, opts: Partial<ServerOptions> = {}): Promise<RunningServer> => {
    const s = await startServer({ port: 0, host: '127.0.0.1', dataDir, emptyRoomUnloadSeconds: 60, ticketSecret: SECRET, log: () => {}, ...opts });
    servers.push(s);
    return s;
  };
  const worldIn = async (dataDir: string, name: string, owner: string, members: string[] = []): Promise<WorldRecord> => {
    const directory: DirectoryStore = createFileDirectoryStore(dataDir);
    const world = await directory.createWorld({ name, ownerUserId: owner, seed: 4242, maxPlayers: 4, visibility: 'public', code: null, generatorVersion: 1, schemaVersion: 1, islandCount: 3, ownerCharacterId: 'rowan' });
    for (const m of members) await directory.addMember({ worldId: world.id, userId: m, characterId: 'rowan', now: Date.now() });
    return world;
  };
  const enter = async (server: RunningServer, userId: string, world: WorldRecord): Promise<{ c: Client; w: Welcome; room: Room; self: () => SimPlayer }> => {
    const c = await Client.connect(server.port);
    clients.push(c);
    c.send({ type: 'client:hello', protocolVersion: PROTOCOL_VERSION, join: { kind: 'world', ticket: ticketFor(userId), worldId: world.id } });
    const w = await c.until(() => c.all.find((m): m is Welcome => m.type === 'server:welcome'));
    const room = server.rooms.get(world.id) as Room;
    return { c, w, room, self: () => room.host.player(w.playerId) as SimPlayer };
  };
  const editPlayer = (room: Room, playerId: string, fn: (p: SimPlayer) => SimPlayer): void => {
    const id = room.host.playerIsland(playerId) as string;
    const sim = room.host.island(id) as NonNullable<ReturnType<Room['host']['island']>>;
    room.host.world = { ...room.host.world, islands: { ...room.host.world.islands, [id]: { ...sim, players: { ...sim.players, [playerId]: fn(sim.players[playerId] as SimPlayer) } } } };
  };
  const slotOf = (p: SimPlayer, itemId: string): number => p.inventory.slots.findIndex((s) => s?.itemId === itemId);
  const savedPlayer = (dataDir: string, world: WorldRecord, userId: string): WorldSave['players'][number] | undefined => {
    const save = JSON.parse(readFileSync(join(dataDir, 'saves', `${encodeURIComponent(world.id)}.json`), 'utf8')) as WorldSave;
    return save.players.find((p) => p.userId === userId);
  };
  /** Gives the player a worn axe plus three more stacks; returns the inventory slot of each. */
  const arm = (room: Room, p: SimPlayer, durability = 77): number[] => {
    room.grant(p.id, [{ itemId: AXE, quantity: 1 }, { itemId: 'wood_log', quantity: 30 }, { itemId: 'stone', quantity: 12 }, { itemId: 'rope', quantity: 5 }]);
    editPlayer(room, p.id, (q) => ({ ...q, inventory: { ...q.inventory, slots: q.inventory.slots.map((s) => (s?.itemId === AXE ? { ...s, durability } : s)) } }));
    const now = room.host.player(p.id) as SimPlayer;
    // the granted items are test setup: make them durable in the world save, as real play would have
    room.save('test setup');
    return [AXE, 'wood_log', 'stone', 'rope'].map((id) => slotOf(now, id));
  };

  afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    for (const s of servers.splice(0)) await s.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('acceptance: axe (reduced durability) and 3 stacks go from world A to world B exactly once; replays are no-ops', async () => {
    const dir = mkdir();
    const server = await boot(dir);
    const [a, b] = [await worldIn(dir, 'A', 'u1'), await worldIn(dir, 'B', 'u1')];
    const ja = await enter(server, 'u1', a);
    const slots = arm(ja.room, ja.self());
    const keys: string[] = [];
    for (const slot of slots) {
      const r = await ja.c.cmd(pack(slot));
      expect(r.ack).toEqual({ status: 'applied' });
      expect(r.order).toBe('satchel-first');
      expect(r.satchel?.update.transfer).toMatchObject({ direction: 'pack', replayed: false });
      keys.push(r.id);
    }
    const store = createFileSatchelStore(dir);
    const held = await store.readSatchel('u1');
    expect(held.filter(Boolean)).toHaveLength(4);
    expect(held.find((s) => s?.itemId === AXE)).toEqual({ itemId: AXE, quantity: 1, durability: 77 });
    ja.c.send({ type: 'client:leave' });
    await sleep(50);
    for (const id of [AXE, 'wood_log', 'stone', 'rope']) expect(JSON.stringify(savedPlayer(dir, a, 'u1')?.state.inventory)).not.toContain(id);

    const jb = await enter(server, 'u1', b);
    expect(jb.w.satchel.slots.filter(Boolean)).toHaveLength(4);
    const unpackKeys: string[] = [];
    for (let slot = 0; slot < 4; slot += 1) {
      const r = await jb.c.cmd(unpack(slot));
      expect(r.ack).toEqual({ status: 'applied' });
      unpackKeys.push(r.id);
    }
    const mine = jb.self();
    expect(mine.inventory.slots.find((s) => s?.itemId === AXE)).toEqual({ itemId: AXE, quantity: 1, durability: 77 });
    expect(total(mine, 'wood_log')).toBe(30);
    expect((await store.readSatchel('u1')).every((s) => s === null)).toBe(true);

    // replays: nothing moves, replayed:true, from the stored row
    const before = JSON.stringify(jb.self().inventory);
    const again = await jb.c.cmd(unpack(0), unpackKeys[0]);
    expect(again.ack).toEqual({ status: 'applied' });
    expect(again.satchel?.update.transfer).toMatchObject({ replayed: true, direction: 'unpack', stack: expect.objectContaining({ itemId: expect.any(String) }) });
    expect(JSON.stringify(jb.self().inventory)).toBe(before);
    expect((await store.readSatchel('u1')).every((s) => s === null)).toBe(true);
    // a pack key replayed in world B is a different world: reused, not applied
    expect((await jb.c.cmd(pack(0), keys[0])).ack).toEqual({ status: 'rejected', reason: 'TRANSFER_KEY_REUSED' });
  }, 30_000);

  it('pack key replay in the same world after the stack is gone returns the stored result', async () => {
    const dir = mkdir();
    const server = await boot(dir);
    const w = await worldIn(dir, 'A', 'u1');
    const j = await enter(server, 'u1', w);
    const [slot] = arm(j.room, j.self());
    const first = await j.c.cmd(pack(slot as number));
    const replay = await j.c.cmd(pack(slot as number), first.id);
    expect(replay.ack).toEqual({ status: 'applied' });
    expect(replay.satchel?.update.transfer).toMatchObject({ replayed: true, key: first.id, stack: { itemId: AXE, durability: 77 } });
    expect((await createFileSatchelStore(dir).readSatchel('u1')).filter(Boolean)).toHaveLength(1);
  });

  describe('crash after each protocol step leaves exactly one copy (real file store, data dir copied at that instant)', () => {
    const steps: TransferStep[] = ['begun', 'mutated', 'saved', 'committed'];
    // where the stack lives after the next start: pack -> world until the save landed; unpack -> satchel until the save landed
    const expectedPack: Record<TransferStep, 'world' | 'satchel'> = { begun: 'world', mutated: 'world', saved: 'satchel', committed: 'satchel' };
    const expectedUnpack: Record<TransferStep, 'world' | 'satchel'> = { begun: 'satchel', mutated: 'satchel', saved: 'world', committed: 'world' };

    for (const direction of ['pack', 'unpack'] as const) {
      for (const step of steps) {
        it(`${direction}: crash after '${step}'`, async () => {
          const dir = mkdir();
          let snapshot: string | null = null;
          const target = { dir: '', armed: false };
          const server = await boot(dir, {
            onTransferStep: (s) => {
              if (target.armed && s === step) {
                snapshot = mkdir();
                cpSync(dir, snapshot, { recursive: true });
              }
            },
          });
          const w = await worldIn(dir, 'A', 'u1');
          const j = await enter(server, 'u1', w);
          const [axeSlot] = arm(j.room, j.self());
          if (direction === 'pack') {
            target.armed = true;
            expect((await j.c.cmd(pack(axeSlot as number))).ack).toEqual({ status: 'applied' });
          } else {
            expect((await j.c.cmd(pack(axeSlot as number))).ack).toEqual({ status: 'applied' });
            j.c.send({ type: 'client:leave' });
            await sleep(50);
            const j2 = await enter(server, 'u1', w);
            target.armed = true;
            expect((await j2.c.cmd(unpack(0))).ack).toEqual({ status: 'applied' });
          }
          expect(snapshot, 'hook ran').not.toBeNull();
          // the "next process" sees only the copy
          const dir2 = snapshot as unknown as string;
          const log: string[] = [];
          const server2 = await boot(dir2, { log: (l) => log.push(l) });
          const j3 = await enter(server2, 'u1', w);
          const inSatchel = (await createFileSatchelStore(dir2).readSatchel('u1')).filter((s) => s?.itemId === AXE).length;
          const inWorld = total(j3.self(), AXE);
          expect(inWorld + inSatchel, `${direction} ${step}`).toBe(1);
          expect(inWorld === 1 ? 'world' : 'satchel').toBe(direction === 'pack' ? expectedPack[step] : expectedUnpack[step]);
          expect(j3.w.satchel.slots.filter((s) => s?.itemId === AXE)).toHaveLength(inSatchel);
          const pendingAfter = await createFileSatchelStore(dir2).listPending();
          expect(pendingAfter).toHaveLength(0);
          if (step === 'begun' || step === 'mutated' || step === 'saved') expect(log.some((l) => l.includes('"evt":"transfer:recover"'))).toBe(true);
          // durability survived whichever side it is on
          const axe = j3.self().inventory.slots.find((s) => s?.itemId === AXE) ?? (await createFileSatchelStore(dir2).readSatchel('u1')).find((s) => s?.itemId === AXE);
          expect(axe?.durability).toBe(77);
        }, 20_000);
      }
    }
  });

  it('a brand-new world that never saved: pack a starting-kit item, crash, restart -> one copy in the regenerated world, satchel empty', async () => {
    const dir = mkdir();
    let snapshot = '';
    const server = await boot(dir, {
      onTransferStep: (s) => {
        if (s === 'mutated') {
          snapshot = mkdir();
          cpSync(dir, snapshot, { recursive: true });
        }
      },
    });
    const w = await worldIn(dir, 'Fresh', 'u1');
    const j = await enter(server, 'u1', w);
    const knife = slotOf(j.self(), 'field_knife');
    expect(knife).toBeGreaterThanOrEqual(0);
    expect((await j.c.cmd(pack(knife))).ack).toEqual({ status: 'applied' });
    const second = await boot(snapshot);
    const j2 = await enter(second, 'u1', w);
    expect(total(j2.self(), 'field_knife')).toBe(1);
    expect((await createFileSatchelStore(snapshot).readSatchel('u1')).every((s) => s === null)).toBe(true);
    expect(await createFileSatchelStore(snapshot).listPending()).toHaveLength(0);
  });

  describe('rules', () => {
    it('refuses kits, bound items (also when equipped), unknown stacks; and a full satchel or occupied named slot', async () => {
      const dir = mkdir();
      const server = await boot(dir);
      const w = await worldIn(dir, 'A', 'u1');
      const j = await enter(server, 'u1', w);
      j.room.grant(j.w.playerId, [{ itemId: 'campfire_kit', quantity: 1 }, { itemId: 'wood_log', quantity: 9 }, { itemId: 'stone', quantity: 9 }, { itemId: 'rope', quantity: 9 }, { itemId: 'berry', quantity: 9 }, { itemId: 'flint', quantity: 9 }]);
      expect((await j.c.cmd(pack(slotOf(j.self(), 'campfire_kit')))).ack).toEqual({ status: 'rejected', reason: 'NOT_PACKABLE' });
      expect((await j.c.cmd(pack(19))).ack).toEqual({ status: 'rejected', reason: 'UNKNOWN_STACK' });
      expect((await j.c.cmd(pack(500))).ack).toEqual({ status: 'rejected', reason: 'UNKNOWN_STACK' });
      // bound: flip the definition for this test only
      const item = ITEM_BY_ID as unknown as Record<string, { bound: boolean }>;
      const original = item.rope;
      item.rope = { ...(original as object), bound: true } as { bound: boolean };
      try {
        expect((await j.c.cmd(pack(slotOf(j.self(), 'rope')))).ack).toEqual({ status: 'rejected', reason: 'NOT_PACKABLE' });
        editPlayer(j.room, j.w.playerId, (p) => ({ ...p, equipment: { ...p.equipment, body: { itemId: 'rope', quantity: 1 } } }));
        const eq = await j.c.cmd({ type: 'satchel:pack', payload: { source: { kind: 'equipment', slot: 'body' }, satchelSlot: null } });
        expect(eq.ack).toEqual({ status: 'rejected', reason: 'NOT_PACKABLE' });
      } finally {
        item.rope = original as { bound: boolean };
      }
      // fill the satchel, then a fifth and an occupied named slot are refused
      for (const id of ['wood_log', 'stone', 'berry', 'flint']) expect((await j.c.cmd(pack(slotOf(j.self(), id)))).ack).toEqual({ status: 'applied' });
      expect((await j.c.cmd(pack(slotOf(j.self(), 'rope')))).ack).toEqual({ status: 'rejected', reason: 'SATCHEL_FULL' });
      expect((await j.c.cmd(unpack(0))).ack).toEqual({ status: 'applied' });
      expect((await j.c.cmd(pack(slotOf(j.self(), 'rope'), 1))).ack).toEqual({ status: 'rejected', reason: 'SATCHEL_FULL' });
      expect((await j.c.cmd(pack(slotOf(j.self(), 'rope'), 0))).ack).toEqual({ status: 'applied' });
    });

    it('equipped item packs by unequipping; hotbar references to a packed slot are cleared', async () => {
      const dir = mkdir();
      const server = await boot(dir);
      const w = await worldIn(dir, 'A', 'u1');
      const j = await enter(server, 'u1', w);
      editPlayer(j.room, j.w.playerId, (p) => ({ ...p, equipment: { ...p.equipment, main_hand: { itemId: AXE, quantity: 1, durability: 50 } } }));
      expect((await j.c.cmd({ type: 'satchel:pack', payload: { source: { kind: 'equipment', slot: 'main_hand' }, satchelSlot: null } })).ack).toEqual({ status: 'applied' });
      expect(j.self().equipment.main_hand).toBeNull();
      const knife = slotOf(j.self(), 'field_knife');
      expect(j.self().inventory.hotbar).toContain(knife);
      expect((await j.c.cmd(pack(knife))).ack).toEqual({ status: 'applied' });
      expect(j.self().inventory.hotbar).not.toContain(knife);
    });

    it('unpack: full inventory refused with nothing moved; out of range and dead refused; pack while dead works', async () => {
      const dir = mkdir();
      const server = await boot(dir);
      const w = await worldIn(dir, 'A', 'u1');
      const j = await enter(server, 'u1', w);
      const [axe] = arm(j.room, j.self());
      expect((await j.c.cmd(pack(axe as number))).ack).toEqual({ status: 'applied' });
      const store = createFileSatchelStore(dir);
      const full = (): void => editPlayer(j.room, j.w.playerId, (p) => ({ ...p, inventory: { ...createInventory(), slots: p.inventory.slots.map((s) => s ?? { itemId: 'wood_log', quantity: 99 }) } }));
      full();
      const before = JSON.stringify(j.self().inventory);
      expect((await j.c.cmd(unpack(0))).ack).toEqual({ status: 'rejected', reason: 'INVENTORY_FULL' });
      expect(JSON.stringify(j.self().inventory)).toBe(before);
      expect((await store.readSatchel('u1'))[0]?.itemId).toBe(AXE);
      expect(await store.listPending()).toHaveLength(0);

      editPlayer(j.room, j.w.playerId, (p) => ({ ...p, inventory: { ...p.inventory, slots: p.inventory.slots.map((s, i) => (i === 0 ? null : s)) } }));
      const spot = j.self().position;
      j.room.teleport(j.w.playerId, { x: spot.x + 4000, y: spot.y + 4000 });
      expect((await j.c.cmd(unpack(0))).ack).toEqual({ status: 'rejected', reason: 'NOT_AT_CHECKPOINT' });
      j.room.teleport(j.w.playerId, spot);
      expect((await j.c.cmd(unpack(3))).ack).toEqual({ status: 'rejected', reason: 'SATCHEL_SLOT_EMPTY' });
      editPlayer(j.room, j.w.playerId, (p) => ({ ...p, lifeState: 'dead' }));
      expect((await j.c.cmd(unpack(0))).ack).toEqual({ status: 'rejected', reason: 'NOT_ALIVE' });
      expect((await store.readSatchel('u1'))[0]?.itemId).toBe(AXE);
      // pack still works while dead
      const rope = slotOf(j.self(), 'wood_log');
      expect((await j.c.cmd(pack(rope))).ack).toEqual({ status: 'applied' });
    });

    it('unpack works at an owned campfire away from spawn and a waystone, not elsewhere', async () => {
      const dir = mkdir();
      const server = await boot(dir);
      const w = await worldIn(dir, 'A', 'u1');
      const j = await enter(server, 'u1', w);
      const [axe] = arm(j.room, j.self());
      expect((await j.c.cmd(pack(axe as number))).ack).toEqual({ status: 'applied' });
      const stone = j.w.snapshot.island.pois.find((p) => p.poiId === 'waystone');
      expect(stone).toBeDefined();
      const at = tileCenter(stone?.interactTile.tx ?? 0, stone?.interactTile.ty ?? 0);
      j.room.teleport(j.w.playerId, { x: at.x + 100, y: at.y });
      expect((await j.c.cmd(unpack(0))).ack).toEqual({ status: 'rejected', reason: 'NOT_AT_CHECKPOINT' });
      j.room.teleport(j.w.playerId, at);
      expect((await j.c.cmd(unpack(0))).ack).toEqual({ status: 'applied' });
    });
  });

  it('two rooms, one account: a second begin while one is pending is refused (BUSY) and nothing duplicates', async () => {
    const dir = mkdir();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let held = false;
    const server = await boot(dir, {
      onTransferStep: async (s) => {
        if (s === 'begun' && !held) {
          held = true;
          await gate;
        }
      },
    });
    const [a, b] = [await worldIn(dir, 'A', 'u1'), await worldIn(dir, 'B', 'u1')];
    const ja = await enter(server, 'u1', a);
    const jb = await enter(server, 'u1', b);
    const [axeA] = arm(ja.room, ja.self());
    const [axeB] = arm(jb.room, jb.self());
    const first = ja.c.cmd(pack(axeA as number));
    await sleep(100);
    const second = await jb.c.cmd(pack(axeB as number));
    expect(second.ack).toEqual({ status: 'rejected', reason: 'BUSY' });
    release();
    expect((await first).ack).toEqual({ status: 'applied' });
    expect(total(ja.self(), AXE) + total(jb.self(), AXE)).toBe(1); // one axe left across both worlds (B kept its own)
    expect((await createFileSatchelStore(dir).readSatchel('u1')).filter((s) => s?.itemId === AXE)).toHaveLength(1);
    // the committed update reached the other room's connection too
    await jb.c.until(() => jb.c.all.find((m): m is SatchelMsg => m.type === 'server:satchel' && m.update.satchel.slots.some((s) => s?.itemId === AXE)));
    // and now B can pack
    expect((await jb.c.cmd(pack(axeB as number))).ack).toEqual({ status: 'applied' });
  });

  it('a prepared row left by a dead room is recovered before a new begin', async () => {
    const dir = mkdir();
    const server = await boot(dir);
    const w = await worldIn(dir, 'A', 'u1');
    const j = await enter(server, 'u1', w);
    const [axe] = arm(j.room, j.self());
    // an orphan: prepared, its key is in no save
    const store = createFileSatchelStore(dir);
    await store.beginTransfer({ key: 'orphan', userId: 'u1', worldId: w.id, direction: 'pack', satchelSlot: null, stack: { itemId: 'rope', quantity: 1 }, now: Date.now() });
    expect((await j.c.cmd(pack(axe as number))).ack).toEqual({ status: 'applied' });
    expect((await store.findTransfer('u1', 'orphan'))?.state).toBe('aborted');
  });

  it('pack then an immediate leave: the parked save no longer has the item and the satchel does', async () => {
    const dir = mkdir();
    const server = await boot(dir);
    const w = await worldIn(dir, 'A', 'u1');
    const j = await enter(server, 'u1', w);
    const [axe] = arm(j.room, j.self());
    const sequence = 0;
    j.c.send({ type: 'client:command', command: { ...pack(axe as number), commandId: randomUUID(), sequence } as PlayerCommand });
    j.c.send({ type: 'client:leave' });
    await j.c.until(() => (j.c.closed ? j.c.all[0] : undefined), 5000);
    expect(JSON.stringify(savedPlayer(dir, w, 'u1')?.state.inventory)).not.toContain(AXE);
    expect((await createFileSatchelStore(dir).readSatchel('u1')).some((s) => s?.itemId === AXE)).toBe(true);
    expect(j.c.all.some((m) => m.type === 'server:ack' && m.result.status === 'applied')).toBe(true);
  });

  it('transferKeys are saved, capped at 16, restored after a restart, and an old replay still answers from the store', async () => {
    const dir = mkdir();
    const server = await boot(dir);
    const w = await worldIn(dir, 'A', 'u1');
    const j = await enter(server, 'u1', w);
    j.room.grant(j.w.playerId, [{ itemId: 'wood_log', quantity: 5 }]);
    const ids: string[] = [];
    for (let i = 0; i < TRANSFER_KEYS_KEPT + 2; i += 1) {
      const r = i % 2 === 0 ? await j.c.cmd(pack(slotOf(j.self(), 'wood_log'))) : await j.c.cmd(unpack(0));
      expect(r.ack).toEqual({ status: 'applied' });
      ids.push(r.id);
    }
    j.c.send({ type: 'client:leave' });
    await j.c.until(() => (j.c.closed ? j.c.all[0] : undefined), 5000);
    const keys = savedPlayer(dir, w, 'u1')?.transferKeys ?? [];
    expect(keys).toHaveLength(TRANSFER_KEYS_KEPT);
    expect(keys).toEqual(ids.slice(-TRANSFER_KEYS_KEPT));
    await server.close();
    servers.pop();
    const second = await boot(dir);
    const j2 = await enter(second, 'u1', w);
    // replay of a committed key after a restart is a no-op, including one older than the saved window
    for (const id of [ids[ids.length - 1] as string, ids[0] as string]) {
      const before = JSON.stringify(j2.self().inventory);
      const r = await j2.c.cmd(ids.indexOf(id) % 2 === 0 ? pack(0) : unpack(0), id);
      expect(r.ack).toEqual({ status: 'applied' });
      expect(r.satchel?.update.transfer?.replayed).toBe(true);
      expect(JSON.stringify(j2.self().inventory)).toBe(before);
    }
    // the keys survive parking and rejoin
    j2.c.send({ type: 'client:leave' });
    await j2.c.until(() => (j2.c.closed ? j2.c.all[0] : undefined), 5000);
    expect(savedPlayer(dir, w, 'u1')?.transferKeys).toEqual(ids.slice(-TRANSFER_KEYS_KEPT));
  }, 30_000);

  it('a save write that fails once is retried and the transfer still commits', async () => {
    const dir = mkdir();
    const { fileStores } = await import('./store-config');
    const stores = fileStores(dir);
    let failures = 1;
    const realSave = stores.saves.save.bind(stores.saves);
    stores.saves.save = async (id, save) => {
      if (failures > 0 && save.players.some((p) => p.transferKeys.length > 0)) {
        failures -= 1;
        throw new Error('disk full (test)');
      }
      return realSave(id, save);
    };
    const server = await boot(dir, { stores });
    const w = await worldIn(dir, 'A', 'u1');
    const j = await enter(server, 'u1', w);
    const [axe] = arm(j.room, j.self());
    const r = await j.c.cmd(pack(axe as number));
    expect(r.ack).toEqual({ status: 'applied' });
    expect(failures).toBe(0);
    expect(JSON.stringify(savedPlayer(dir, w, 'u1')?.state.inventory)).not.toContain(AXE);
  }, 15_000);
});
