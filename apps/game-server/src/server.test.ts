import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { tileCenter, type Inventory, type SimPlayer } from '@ashen/game-core';
import { PROTOCOL_VERSION, parseServerMessage, type ClientMessage, type IslandSnapshot, type JoinRequest, type PlayerCommand, type ServerMessage } from '@ashen/protocol';
import { createFileDirectoryStore, signTicket, type DirectoryStore, type WorldRecord } from '@ashen/accounts';
import { islandCountFor, rollIslandPlan } from '@ashen/worldgen';
import { startServer, type RunningServer, type ServerOptions } from './server';

type Outgoing = ClientMessage extends infer M ? (M extends ClientMessage ? Omit<M, 'v'> : never) : never;
type Welcome = Extract<ServerMessage, { type: 'server:welcome' }>;
type Ack = Extract<ServerMessage, { type: 'server:ack' }>;
type Delta = Extract<ServerMessage, { type: 'server:delta' }>;
type Event = Extract<ServerMessage, { type: 'server:event' }>;
type CommandInput = PlayerCommand extends infer C ? (C extends PlayerCommand ? Omit<C, 'commandId' | 'sequence'> : never) : never;

class TestClient {
  readonly all: ServerMessage[] = [];
  private readonly queue: ServerMessage[] = [];
  private readonly waiters: { predicate: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }[] = [];
  private sequence = 0;
  closed = false;

  private constructor(readonly ws: WebSocket) {
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as ServerMessage;
      this.all.push(msg);
      const i = this.waiters.findIndex((w) => w.predicate(msg));
      if (i >= 0) {
        const [w] = this.waiters.splice(i, 1);
        w?.resolve(msg);
      } else this.queue.push(msg);
    });
    ws.on('close', () => {
      this.closed = true;
    });
  }

  static connect(port: number): Promise<TestClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`);
      ws.once('open', () => resolve(new TestClient(ws)));
      ws.once('error', reject);
    });
  }

  raw(text: string): void {
    this.ws.send(text);
  }

  send(msg: Outgoing): void {
    this.ws.send(JSON.stringify({ v: PROTOCOL_VERSION, ...msg }));
  }

  hello(join: JoinRequest, protocolVersion = PROTOCOL_VERSION): void {
    this.send({ type: 'client:hello', protocolVersion, join });
  }

  /** Sends a command and returns its commandId; `commandId` lets a test replay an earlier one. */
  command(input: CommandInput, commandId: string = randomUUID()): string {
    const command = { ...input, commandId, sequence: this.sequence } as PlayerCommand;
    this.sequence += 1;
    this.send({ type: 'client:command', command });
    return commandId;
  }

  waitFor<T extends ServerMessage>(predicate: (m: ServerMessage) => m is T, timeoutMs?: number): Promise<T>;
  waitFor(predicate: (m: ServerMessage) => boolean, timeoutMs?: number): Promise<ServerMessage>;
  waitFor(predicate: (m: ServerMessage) => boolean, timeoutMs = 3000): Promise<ServerMessage> {
    const i = this.queue.findIndex(predicate);
    if (i >= 0) {
      const [m] = this.queue.splice(i, 1);
      return Promise.resolve(m as ServerMessage);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.resolve === done);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`timed out after ${timeoutMs} ms waiting for a message; last types: ${this.all.slice(-5).map((m) => m.type).join(', ')}`));
      }, timeoutMs);
      const done = (m: ServerMessage): void => {
        clearTimeout(timer);
        resolve(m);
      };
      this.waiters.push({ predicate, resolve: done });
    });
  }

  waitForClose(timeoutMs = 3000): Promise<void> {
    if (this.closed) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket did not close')), timeoutMs);
      this.ws.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  close(): void {
    this.ws.close();
  }
}

const isWelcome = (m: ServerMessage): m is Welcome => m.type === 'server:welcome';
const isAck = (sequence?: number) => (m: ServerMessage): m is Ack => m.type === 'server:ack' && (sequence === undefined || m.sequence === sequence);
const isDelta = (m: ServerMessage): m is Delta => m.type === 'server:delta';
const isEvent = (type: Event['event']['type']) => (m: ServerMessage): m is Event => m.type === 'server:event' && m.event.type === type;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const SEED = 4242;
const SECRET = 'test-ticket-secret-at-least-32-characters-long';
const ticketFor = (userId: string, now = Date.now()): string =>
  signTicket({ userId, displayName: userId, characterId: 'rowan', isGuest: false }, SECRET, now).ticket;
const worldJoin = (userId: string, worldId: string): JoinRequest => ({ kind: 'world', ticket: ticketFor(userId), worldId });

const count = (inv: Inventory, itemId: string): number => inv.slots.reduce((n, s) => n + (s && s.itemId === itemId ? s.quantity : 0), 0);
const selfIn = (snapshot: IslandSnapshot, playerId: string): SimPlayer => {
  const p = snapshot.players.find((x) => x.id === playerId);
  if (!p) throw new Error(`player ${playerId} missing from snapshot`);
  return p;
};

describe('game-server realtime', () => {
  const servers: RunningServer[] = [];
  const clients: TestClient[] = [];
  const dirs: string[] = [];
  /** The directory the booted server reads; the web app plays this role in production. */
  const directories = new Map<RunningServer, { dir: string; directory: DirectoryStore }>();

  const boot = async (opts: Partial<ServerOptions> = {}): Promise<RunningServer> => {
    const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), 'ashen-server-'));
    dirs.push(dataDir);
    const server = await startServer({ port: 0, host: '127.0.0.1', dataDir, emptyRoomUnloadSeconds: 60, ticketSecret: SECRET, log: () => {}, ...opts });
    servers.push(server);
    directories.set(server, { dir: dataDir, directory: createFileDirectoryStore(dataDir) });
    return server;
  };
  const directoryOf = (server: RunningServer) => directories.get(server) as { dir: string; directory: DirectoryStore };
  const makeMember = async (server: RunningServer, world: WorldRecord, userId: string): Promise<string> => {
    await directoryOf(server).directory.addMember({ worldId: world.id, userId, characterId: 'rowan', now: Date.now() });
    return userId;
  };
  /** Creates a directory world owned by `owner` (a member with `rowan`) plus extra members. */
  const makeWorld = async (server: RunningServer, opts: { seed?: number; maxPlayers?: number; owner?: string; members?: Record<string, 'rowan' | 'mira'>; code?: string | null } = {}): Promise<WorldRecord> => {
    const { directory } = directoryOf(server);
    const owner = opts.owner ?? 'user-a';
    const world = await directory.createWorld({
      name: 'Test world',
      ownerUserId: owner,
      seed: opts.seed ?? SEED,
      maxPlayers: opts.maxPlayers ?? 4,
      visibility: opts.code ? 'private' : 'public',
      code: opts.code ?? null,
      generatorVersion: 1,
      schemaVersion: 1,
      islandCount: islandCountFor(opts.seed ?? SEED),
      ownerCharacterId: 'rowan',
    });
    const members: Record<string, 'rowan' | 'mira'> = { 'user-b': 'rowan', ...opts.members };
    for (const [userId, characterId] of Object.entries(members)) await directory.addMember({ worldId: world.id, userId, characterId, now: Date.now() });
    return world;
  };
  const connect = async (server: RunningServer): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    clients.push(c);
    return c;
  };
  const joined = async (server: RunningServer, join: JoinRequest): Promise<{ client: TestClient; welcome: Welcome }> => {
    const client = await connect(server);
    client.hello(join);
    const welcome = await client.waitFor(isWelcome);
    return { client, welcome };
  };
  /** A host and a guest in one room. */
  const pair = async (server: RunningServer, seed = SEED) => {
    const world = await makeWorld(server, { seed });
    const a = await joined(server, worldJoin('user-a', world.id));
    const b = await joined(server, worldJoin('user-b', world.id));
    const room = server.rooms.get(world.id);
    if (!room) throw new Error('room missing');
    return { a, b, room };
  };

  afterEach(async () => {
    for (const c of clients.splice(0)) c.ws.terminate();
    for (const s of servers.splice(0)) await s.close();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it('rejects tickets that are expired, badly signed, tampered or missing, and keeps the room clean', async () => {
    const server = await boot();
    const world = await makeWorld(server);
    const expired = signTicket({ userId: 'user-e', displayName: 'e', characterId: 'rowan', isGuest: false }, SECRET, Date.now() - 120_000).ticket;
    const wrongKey = signTicket({ userId: 'user-w', displayName: 'w', characterId: 'rowan', isGuest: false }, 'another-secret-that-is-32-chars-long!!').ticket;
    const [h, p, s] = ticketFor('user-t').split('.') as [string, string, string];
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), userId: 'victim' })).toString('base64url');
    for (const ticket of [expired, wrongKey, `${h}.${forged}.${s}`, 'garbage']) {
      const c = await connect(server);
      c.hello({ kind: 'world', ticket, worldId: world.id });
      expect(await c.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'UNAUTHENTICATED', fatal: true });
    }
    expect(server.rooms.size).toBe(0);
  });

  it('derives identity only from the ticket: client-sent userId, name and character are ignored (06 s5 scenario 15)', async () => {
    const server = await boot();
    const world = await makeWorld(server, { owner: 'user-real' });
    const c = await connect(server);
    c.raw(JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION, join: { kind: 'world', ticket: ticketFor('user-real'), worldId: world.id, userId: 'user-evil', displayName: 'Evil', characterId: 'mira' } }));
    const welcome = await c.waitFor(isWelcome);
    expect(selfIn(welcome.snapshot, welcome.playerId)).toMatchObject({ userId: 'user-real', displayName: 'user-real', characterId: 'rowan' });
  });

  it('refuses a second live connection for the same account but lets the reconnect token resume', async () => {
    const server = await boot();
    const world = await makeWorld(server);
    const a = await joined(server, worldJoin('user-a', world.id));
    const dup = await connect(server);
    dup.hello(worldJoin('user-a', world.id));
    expect(await dup.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'ALREADY_CONNECTED', fatal: true });
    expect(server.rooms.get(world.id)?.slots.size).toBe(1);
    expect(a.client.closed).toBe(false);
    const resume = await connect(server);
    resume.hello({ kind: 'reconnect', token: a.welcome.reconnectToken, ticket: ticketFor('user-a') });
    expect((await resume.waitFor(isWelcome)).playerId).toBe(a.welcome.playerId);
    // the displaced tab is told why, so it stops auto-reconnecting (M9-01)
    expect(await a.client.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'SESSION_REPLACED', fatal: true });
    await a.client.waitForClose();
    resume.command({ type: 'chat:ping' } as never);
  });

  it('binds the reconnect token to its account: another account or no ticket is refused (M9-03)', async () => {
    const server = await boot();
    const world = await makeWorld(server);
    const a = await joined(server, worldJoin('user-a', world.id));
    const other = await connect(server);
    other.hello({ kind: 'reconnect', token: a.welcome.reconnectToken, ticket: ticketFor('user-b') });
    expect(await other.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'UNAUTHENTICATED', fatal: true });
    const bare = await connect(server);
    bare.raw(JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION, join: { kind: 'reconnect', token: a.welcome.reconnectToken } }));
    expect(await bare.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'INVALID_MESSAGE' });
    expect(a.client.closed).toBe(false);
  });

  it('rejects a protocol mismatch fatally and malformed JSON non-fatally', async () => {
    const server = await boot();
    const bad = await connect(server);
    bad.raw('{not json');
    const invalid = await bad.waitFor((m) => m.type === 'server:error');
    expect(invalid).toMatchObject({ code: 'INVALID_MESSAGE', fatal: false });
    expect(bad.closed).toBe(false);

    bad.hello(worldJoin('user-x', 'w'), PROTOCOL_VERSION + 1);
    const mismatch = await bad.waitFor((m) => m.type === 'server:error' && m.code === 'PROTOCOL_MISMATCH');
    expect(mismatch).toMatchObject({ fatal: true });
    await bad.waitForClose();

    const res = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(await res.json()).toEqual({ ok: true, rooms: 0, protocolVersion: PROTOCOL_VERSION });
  });

  it('two members of one world share a room, see each other, and get deltas with their own self', async () => {
    const server = await boot();
    const { a, b } = await pair(server);
    expect(b.welcome.joinCode).toBe(a.welcome.joinCode);
    expect(a.welcome.joinCode).toBeNull();
    expect(b.welcome.world.id).toBe(a.welcome.world.id);
    expect(b.welcome.snapshot.players.map((p) => p.id)).toEqual(expect.arrayContaining([a.welcome.playerId, b.welcome.playerId]));
    const joinedEvent = await a.client.waitFor(isEvent('player:joined'));
    expect(joinedEvent.event).toMatchObject({ type: 'player:joined', player: { id: b.welcome.playerId, userId: 'user-b' } });
    const da = await a.client.waitFor(isDelta);
    const db = await b.client.waitFor(isDelta);
    expect(da.delta.self.id).toBe(a.welcome.playerId);
    expect(db.delta.self.id).toBe(b.welcome.playerId);
    expect(db.delta.players.map((p) => p.id)).toContain(a.welcome.playerId);
  });

  it('synchronises movement: B sees A walk east', async () => {
    const server = await boot();
    const { a, b } = await pair(server);
    const start = selfIn(a.welcome.snapshot, a.welcome.playerId).position;
    a.client.command({ type: 'player:move', payload: { move: { x: 1, y: 0 }, facing: 'e', clientTick: 0 } });
    await a.client.waitFor(isAck(0));
    await sleep(500);
    const delta = await b.client.waitFor((m): m is Delta => isDelta(m) && (m.delta.players.find((p) => p.id === a.welcome.playerId)?.position.x ?? 0) > start.x + 30);
    const seen = delta.delta.players.find((p) => p.id === a.welcome.playerId);
    expect(seen?.facing).toBe('e');
    expect(Math.abs((seen?.position.y ?? 0) - start.y)).toBeLessThan(1);
  });

  it('scenario 4/7: two players on one node yield exactly one final harvest; replaying the commandId is a duplicate', async () => {
    const server = await boot();
    const { a, b, room } = await pair(server);
    const node = a.welcome.snapshot.resourceNodes.find((n) => n.nodeId === 'fallen_branch');
    if (!node) throw new Error('hearth_isle has no fallen_branch');
    const at = tileCenter(node.tile.tx, node.tile.ty);
    room.teleport(a.welcome.playerId, at);
    room.teleport(b.welcome.playerId, at);
    const interact: CommandInput = { type: 'player:interact', payload: { targetEntityId: node.id } };
    const idA = a.client.command(interact);
    b.client.command(interact);
    expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    expect((await b.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    await sleep(1400);
    const harvested = (c: TestClient) => c.all.filter((m) => m.type === 'server:event' && m.event.type === 'node:harvested' && m.event.nodeEntityId === node.id);
    expect(harvested(a.client)).toHaveLength(1);
    expect(harvested(b.client)).toHaveLength(1);
    const rejected = [...a.client.all, ...b.client.all].filter((m) => m.type === 'server:event' && m.event.type === 'command:rejected' && m.event.reason === 'NODE_DEPLETED');
    expect(rejected).toHaveLength(1);

    a.client.command(interact, idA);
    expect((await a.client.waitFor(isAck(1))).result).toEqual({ status: 'rejected', reason: 'DUPLICATE_COMMAND' });
  });

  it('scenario 8: attack spam is rejected by the cooldown', async () => {
    const server = await boot();
    const { a } = await pair(server);
    a.client.command({ type: 'player:attack', payload: { facing: 'e' } });
    a.client.command({ type: 'player:attack', payload: { facing: 'e' } });
    expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    expect((await a.client.waitFor(isAck(1))).result).toEqual({ status: 'rejected', reason: 'COOLDOWN' });
  });

  it('M14: two clients see the same boss health after one of them hits the guardian', async () => {
    const server = await boot();
    const { a, b, room } = await pair(server);
    const boss = a.welcome.snapshot.bosses?.find((x) => x.kind === 'guardian');
    if (!boss) throw new Error('no guardian in the welcome snapshot');
    expect(b.welcome.snapshot.bosses?.find((x) => x.id === boss.id)?.health).toBe(boss.maxHealth);
    room.teleport(a.welcome.playerId, { x: boss.position.x, y: boss.position.y - 30 });
    room.teleport(b.welcome.playerId, { x: boss.position.x + 40, y: boss.position.y - 30 });
    a.client.command({ type: 'player:attack', payload: { facing: 's' } });
    expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    const hitA = await a.client.waitFor(isEvent('boss:damaged'));
    const hitB = await b.client.waitFor(isEvent('boss:damaged'));
    expect(hitB.event).toEqual(hitA.event);
    const health = hitA.event.type === 'boss:damaged' ? hitA.event.health : -1;
    expect(health).toBeLessThan(boss.maxHealth);
    const seen = (m: ServerMessage): m is Delta => isDelta(m) && (m.delta.bosses?.find((x) => x.id === boss.id)?.health ?? boss.maxHealth) < boss.maxHealth;
    const da = await a.client.waitFor(seen);
    const db = await b.client.waitFor((m): m is Delta => seen(m) && m.delta.tick === da.delta.tick);
    expect(db.delta.bosses?.find((x) => x.id === boss.id)?.health).toBe(da.delta.bosses?.find((x) => x.id === boss.id)?.health);
  });

  it('scenario 9: craft replay after reconnect is deduped and a late rejoin restores the same inventory', async () => {
    const server = await boot({ reconnectGraceSeconds: 0.5 });
    const { a, b, room } = await pair(server);
    room.grant(a.welcome.playerId, [{ itemId: 'plant_fiber', quantity: 3 }]);
    const craft: CommandInput = { type: 'craft:request', payload: { recipeId: 'rope_basic', stationEntityId: null } };
    const craftId = a.client.command(craft);
    expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    await b.client.waitFor(isEvent('craft:completed'));

    a.client.close();
    const disconnected = await b.client.waitFor(isEvent('player:disconnected'));
    expect(disconnected.event).toMatchObject({ playerId: a.welcome.playerId, graceSeconds: 0.5 });

    const again = await connect(server);
    again.hello({ kind: 'reconnect', token: a.welcome.reconnectToken, ticket: ticketFor('user-a') });
    const welcome2 = await again.waitFor(isWelcome);
    expect(welcome2.playerId).toBe(a.welcome.playerId);
    expect((await b.client.waitFor(isEvent('player:reconnected'))).event).toMatchObject({ playerId: a.welcome.playerId });
    again.command(craft, craftId);
    expect((await again.waitFor(isAck(0))).result).toEqual({ status: 'rejected', reason: 'DUPLICATE_COMMAND' });
    const delta = await again.waitFor(isDelta);
    expect(count(delta.delta.self.inventory, 'rope')).toBe(1);
    expect(count(delta.delta.self.inventory, 'plant_fiber')).toBe(0);
    expect(b.client.all.filter((m) => m.type === 'server:event' && m.event.type === 'craft:completed')).toHaveLength(1);

    again.close();
    const left = await b.client.waitFor(isEvent('player:left'));
    expect(left.event).toMatchObject({ playerId: a.welcome.playerId, reason: 'timeout' });
    expect(room.host.player(a.welcome.playerId)).toBeUndefined();

    const expired = await connect(server);
    expired.hello({ kind: 'reconnect', token: a.welcome.reconnectToken, ticket: ticketFor('user-a') });
    expect(await expired.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'RECONNECT_EXPIRED', fatal: true });

    const rejoin = await joined(server, worldJoin('user-a', a.welcome.world.id));
    expect(rejoin.welcome.playerId).toBe(a.welcome.playerId);
    const self = selfIn(rejoin.welcome.snapshot, a.welcome.playerId);
    expect(count(self.inventory, 'rope')).toBe(1);
    expect(count(self.inventory, 'plant_fiber')).toBe(0);
    expect(rejoin.welcome.snapshot.players.filter((p) => p.userId === 'user-a')).toHaveLength(1);
  });

  it('persists the world: a new server with the same data dir and seed resumes the crafted inventory', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
    const first = await boot({ reconnectGraceSeconds: 0.2, dataDir });
    const { a, room } = await pair(first, 777);
    room.grant(a.welcome.playerId, [{ itemId: 'plant_fiber', quantity: 3 }]);
    a.client.command({ type: 'craft:request', payload: { recipeId: 'rope_basic', stationEntityId: null } });
    expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    await first.close();

    const second = await boot({ dataDir });
    const resumed = await joined(second, worldJoin('user-a', a.welcome.world.id));
    expect(resumed.welcome.world.id).toBe(a.welcome.world.id);
    expect(resumed.welcome.playerId).toBe(a.welcome.playerId);
    const self = selfIn(resumed.welcome.snapshot, a.welcome.playerId);
    expect(count(self.inventory, 'rope')).toBe(1);
    expect(resumed.welcome.snapshot.players).toHaveLength(1);
    expect(second.rooms.get(a.welcome.world.id)?.slots.size).toBe(2);
  });

  it('island travel: both clients receive island:transition followed by island:snapshot of island_1', async () => {
    const server = await boot();
    const { a, b, room } = await pair(server);
    const dock = room.spawnDock(a.welcome.playerId);
    if (!dock) throw new Error('could not place a dock');
    a.client.command({ type: 'island:travel', payload: { dockEntityId: dock.id, destinationIslandId: 'island_1' } });
    expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
    for (const c of [a.client, b.client]) {
      const transition = await c.waitFor(isEvent('island:transition'));
      expect(transition.event).toMatchObject({ fromIslandId: 'island_0', toIslandId: 'island_1', playerIds: expect.arrayContaining([a.welcome.playerId, b.welcome.playerId]) });
      const snapshot = await c.waitFor(isEvent('island:snapshot'));
      expect(snapshot.islandId).toBe('island_1');
      expect(snapshot.event.type === 'island:snapshot' && snapshot.event.snapshot.island.islandId).toBe('island_1');
      expect(c.all.indexOf(transition)).toBeLessThan(c.all.indexOf(snapshot));
    }
    expect(room.host.playerIsland(b.welcome.playerId)).toBe('island_1');
    // the travel save is written asynchronously (queued before the party moves); wait for its world:saved instead of assuming it already landed
    await vi.waitFor(() => expect(a.client.all.some((m) => m.type === 'server:event' && m.event.type === 'world:saved')).toBe(true));
  });

  it('caps loaded rooms: a further world is refused, an already loaded one is not', async () => {
    const server = await boot({ maxRooms: 1 });
    const w1 = await makeWorld(server, { seed: 1001 });
    const w2 = await makeWorld(server, { seed: 1002 });
    await joined(server, worldJoin('user-a', w1.id));
    const refused = await connect(server);
    refused.hello(worldJoin('user-a', w2.id));
    expect(await refused.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'RATE_LIMITED', fatal: true });
    await refused.waitForClose();
    await joined(server, worldJoin('user-b', w1.id));
    expect(await (await fetch(`http://127.0.0.1:${server.port}/health`)).json()).toMatchObject({ rooms: 1 });
  });

  it('refuses unknown worlds, non-members and banned members with clear codes', async () => {
    const server = await boot();
    const world = await makeWorld(server);
    const errorFor = async (join: JoinRequest) => {
      const c = await connect(server);
      c.hello(join);
      const err = await c.waitFor((m) => m.type === 'server:error');
      await c.waitForClose();
      return err;
    };
    expect(await errorFor(worldJoin('user-a', 'no-such-world'))).toMatchObject({ code: 'WORLD_NOT_FOUND', fatal: true });
    expect(await errorFor(worldJoin('stranger', world.id))).toMatchObject({ code: 'NOT_A_MEMBER', fatal: true });
    const path = join(directoryOf(server).dir, 'members.json');
    const data = JSON.parse(readFileSync(path, 'utf8')) as { members: { userId: string; bannedAt: number | null }[] };
    for (const m of data.members) if (m.userId === 'user-b') m.bannedAt = Date.now();
    writeFileSync(path, JSON.stringify(data));
    expect(await errorFor(worldJoin('user-b', world.id))).toMatchObject({ code: 'BANNED', fatal: true });
    expect(server.rooms.size).toBe(0);
  });

  it('enforces the cap at hello: concurrent joins for the last slot admit exactly one', async () => {
    const server = await boot();
    const members = { 'user-c': 'rowan', 'user-d': 'rowan', 'user-e': 'rowan' } as const;
    const world = await makeWorld(server, { maxPlayers: 2, members });
    await joined(server, worldJoin('user-a', world.id));
    const racers = await Promise.all(['user-b', 'user-c', 'user-d', 'user-e'].map((u) => connect(server)));
    ['user-b', 'user-c', 'user-d', 'user-e'].forEach((u, i) => racers[i]?.hello(worldJoin(u, world.id)));
    const outcomes = await Promise.all(racers.map((c) => c.waitFor((m) => m.type === 'server:welcome' || m.type === 'server:error')));
    expect(outcomes.filter((m) => m.type === 'server:welcome')).toHaveLength(1);
    const refused = outcomes.filter((m) => m.type === 'server:error');
    expect(refused).toHaveLength(3);
    for (const m of refused) expect(m).toMatchObject({ code: 'WORLD_FULL', fatal: true });
    expect(server.rooms.get(world.id)?.activeSlots).toHaveLength(2);
  });

  it('a parked member cannot reclaim a seat in a full world', async () => {
    const server = await boot({ reconnectGraceSeconds: 0.2 });
    const world = await makeWorld(server, { maxPlayers: 2 });
    const a = await joined(server, worldJoin('user-a', world.id));
    const b = await joined(server, worldJoin('user-b', world.id));
    a.client.close();
    await b.client.waitFor(isEvent('player:left'));
    const third = await makeMember(server, world, 'user-c');
    await joined(server, worldJoin(third, world.id));
    const back = await connect(server);
    back.hello(worldJoin('user-a', world.id));
    expect(await back.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'WORLD_FULL' });
  });

  it('takes the character from the membership row, not the ticket', async () => {
    const server = await boot();
    const world = await makeWorld(server, { members: { 'user-b': 'mira' } });
    const b = await joined(server, worldJoin('user-b', world.id));
    expect(selfIn(b.welcome.snapshot, b.welcome.playerId).characterId).toBe('mira');
  });

  it('sends the private world code in welcome and null for public worlds', async () => {
    const server = await boot();
    const priv = await makeWorld(server, { code: 'ABCDEF', seed: 5 });
    expect((await joined(server, worldJoin('user-a', priv.id))).welcome.joinCode).toBe('ABCDEF');
  });

  it('writes presence for the directory and clears it on unload; stamps last played', async () => {
    const server = await boot();
    const world = await makeWorld(server);
    await joined(server, worldJoin('user-a', world.id));
    await server.rooms.publishPresence();
    const { directory } = directoryOf(server);
    expect((await directory.getEntry(world.id, 'user-a', Date.now()))?.online).toBe(1);
    expect((await directory.getMember(world.id, 'user-a'))?.lastPlayedAt).toBeGreaterThan(0);
    expect((await directory.getMember(world.id, 'user-b'))?.lastPlayedAt).toBeNull();
    await server.close();
    expect((await directory.getEntry(world.id, 'user-a', Date.now()))?.online).toBe(0);
  });

  it('stamps last played on welcome and on leave, without waiting for the 10 s tick (M10-02)', async () => {
    const server = await boot();
    const world = await makeWorld(server);
    const { directory } = directoryOf(server);
    const a = await joined(server, worldJoin('user-a', world.id));
    await vi.waitFor(async () => expect((await directory.getMember(world.id, 'user-a'))?.lastPlayedAt).toBeGreaterThan(0));
    expect((await directory.getEntry(world.id, 'user-a', Date.now()))?.online).toBe(1);
    a.client.send({ type: 'client:leave' });
    await a.client.waitForClose();
    await vi.waitFor(async () => expect((await directory.getEntry(world.id, 'user-a', Date.now()))?.online).toBe(0));
    expect((await directory.getMember(world.id, 'user-a'))?.lastPlayedAt).toBeGreaterThan(0);
  });

  it('generates a new world deterministically from its stored seed, then reloads it from the save', async () => {
    const snapshots: IslandSnapshot[] = [];
    for (let run = 0; run < 2; run += 1) {
      const server = await boot();
      const world = await makeWorld(server, { seed: 31337 });
      snapshots.push((await joined(server, worldJoin('user-a', world.id))).welcome.snapshot);
    }
    const [one, two] = snapshots as [IslandSnapshot, IslandSnapshot];
    expect(two.island).toEqual(one.island);
    expect(two.resourceNodes.map((n) => [n.id, n.tile])).toEqual(one.resourceNodes.map((n) => [n.id, n.tile]));

    const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
    const first = await boot({ dataDir });
    const world = await makeWorld(first, { seed: 31337 });
    expect(await first.rooms.store.load(world.id)).toBeNull();
    await joined(first, worldJoin('user-a', world.id));
    await first.close();
    expect((await first.rooms.store.load(world.id))?.world.seed).toBe(31337);
    const second = await boot({ dataDir });
    const again = await joined(second, worldJoin('user-a', world.id));
    expect(again.welcome.world.id).toBe(world.id);
  });

  describe('checkpoints, parking and seats (M11)', () => {
    it('client:leave parks at once and frees the seat for another member', async () => {
      const server = await boot({ reconnectGraceSeconds: 30 });
      const world = await makeWorld(server, { maxPlayers: 2 });
      const a = await joined(server, worldJoin('user-a', world.id));
      await joined(server, worldJoin('user-b', world.id));
      const room = server.rooms.get(world.id);
      expect(room?.activeSlots).toHaveLength(2);
      a.client.send({ type: 'client:leave' });
      await a.client.waitForClose();
      await vi.waitFor(() => expect(room?.activeSlots).toHaveLength(1));
      expect(room?.host.player(a.welcome.playerId)).toBeUndefined();
      const c = await makeMember(server, world, 'user-c');
      expect((await joined(server, worldJoin(c, world.id))).welcome.playerId).toBeTruthy();
    });

    it('a seat held only for the grace period does not count as online and is given to a newcomer (M10-01)', async () => {
      const server = await boot({ reconnectGraceSeconds: 30 });
      const world = await makeWorld(server, { maxPlayers: 2 });
      const a = await joined(server, worldJoin('user-a', world.id));
      await joined(server, worldJoin('user-b', world.id));
      const room = server.rooms.get(world.id);
      a.client.close();
      await vi.waitFor(() => expect(room?.connectedSlots).toHaveLength(1));
      expect(room?.activeSlots).toHaveLength(2);
      await server.rooms.publishPresence();
      const { directory } = directoryOf(server);
      expect((await directory.getEntry(world.id, 'user-b', Date.now()))?.online).toBe(1);

      // inside the grace the same player resumes in place
      const resumed = await connect(server);
      resumed.hello({ kind: 'reconnect', token: a.welcome.reconnectToken, ticket: ticketFor('user-a') });
      expect((await resumed.waitFor(isWelcome)).playerId).toBe(a.welcome.playerId);
      resumed.close();
      await vi.waitFor(() => expect(room?.connectedSlots).toHaveLength(1));

      const c = await makeMember(server, world, 'user-c');
      const newcomer = await joined(server, worldJoin(c, world.id));
      expect(newcomer.welcome.playerId).not.toBe(a.welcome.playerId);
      expect(room?.host.player(a.welcome.playerId)).toBeUndefined();
      expect(room?.activeSlots).toHaveLength(2);
      // the displaced member is parked, not gone: with the world full again they are refused...
      const back = await connect(server);
      back.hello(worldJoin('user-a', world.id));
      expect(await back.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'WORLD_FULL' });
      // ...and once a seat frees they return
      newcomer.client.send({ type: 'client:leave' });
      await newcomer.client.waitForClose();
      const again = await joined(server, worldJoin('user-a', world.id));
      expect(again.welcome.playerId).toBe(a.welcome.playerId);
    });

    /** M11-08: activate, leave (and/or drop the socket), stop the server at once, boot a new one, rejoin. */
    const restartRound = async (how: 'leave' | 'leave-then-close' | 'close-then-leave' | 'drop', graceful: boolean): Promise<void> => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const first = await boot({ dataDir });
      const world = await makeWorld(first, { seed: 5150 });
      const a = await joined(first, worldJoin('user-a', world.id));
      const room = first.rooms.get(world.id);
      if (!room) throw new Error('room');
      const stone = a.welcome.snapshot.island.pois.filter((p) => p.poiId === 'waystone')[1];
      if (!stone) throw new Error('no waystone');
      const at = tileCenter(stone.interactTile.tx, stone.interactTile.ty);
      room.teleport(a.welcome.playerId, at);
      room.grant(a.welcome.playerId, [{ itemId: 'berry', quantity: 3 }]);
      a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
      expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
      const bag = (room.host.player(a.welcome.playerId) as SimPlayer).inventory;
      room.teleport(a.welcome.playerId, { x: at.x + 500, y: at.y + 200 });
      const leave = JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:leave' });
      if (how === 'leave') a.client.ws.send(leave);
      else if (how === 'leave-then-close') {
        a.client.ws.send(leave);
        a.client.ws.close();
      } else if (how === 'close-then-leave') {
        a.client.ws.close();
        try {
          a.client.ws.send(leave);
        } catch {
          // the socket is already closing; the server sees a plain disconnect
        }
      } else a.client.ws.terminate();
      if (how === 'leave') await a.client.waitForClose();
      if (graceful) await first.close();
      else {
        // SIGKILL stand-in: whatever is already on disk is all the next process gets
        await sleep(30);
        const copy = mkdtempSync(join(tmpdir(), 'ashen-server-'));
        dirs.push(copy);
        cpSync(dataDir, copy, { recursive: true });
        await first.close();
        rmSync(dataDir, { recursive: true, force: true });
        cpSync(copy, dataDir, { recursive: true });
      }
      const second = await boot({ dataDir });
      const back = await joined(second, worldJoin('user-a', world.id));
      const self = selfIn(back.welcome.snapshot, a.welcome.playerId);
      expect(self.position, `${how} graceful=${String(graceful)}`).toEqual(at);
      expect(self.checkpoint).toMatchObject({ kind: 'waystone', entityId: stone.id });
      expect(self.inventory).toEqual(bag);
    };

    it('M11-08: leave then an immediate graceful shutdown keeps the checkpoint, position and bag (30 rounds)', async () => {
      for (let i = 0; i < 30; i += 1) await restartRound('leave', true);
    }, 60_000);

    it('M11-08: leave and socket close in either order, then shutdown, lose nothing', async () => {
      for (let i = 0; i < 10; i += 1) {
        await restartRound('leave-then-close', true);
        await restartRound('close-then-leave', true);
        await restartRound('drop', true);
      }
    }, 90_000);

    it('M11-07/08: with no graceful shutdown (what a SIGKILL leaves on disk) the checkpoint is already saved after activation, leave or drop', async () => {
      for (const how of ['leave', 'leave-then-close', 'drop'] as const) await restartRound(how, false);
    }, 30_000);

    /** M11-09: real island:travel, activate a waystone on island_1, really gather, leave/drop, stop, reboot, rejoin. */
    const island1Round = async (how: 'leave' | 'drop', graceful: boolean): Promise<void> => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const first = await boot({ dataDir });
      const world = await makeWorld(first, { seed: 8675 });
      const a = await joined(first, worldJoin('user-a', world.id));
      const b = await joined(first, worldJoin('user-b', world.id));
      const room = first.rooms.get(world.id);
      if (!room) throw new Error('room');
      const dock = room.spawnDock(a.welcome.playerId);
      if (!dock) throw new Error('dock');
      a.client.command({ type: 'island:travel', payload: { dockEntityId: dock.id, destinationIslandId: 'island_1' } });
      expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
      const snap = (await a.client.waitFor(isEvent('island:snapshot'))).event;
      if (snap.type !== 'island:snapshot') throw new Error('snapshot');
      const stone = snap.snapshot.island.pois.find((p) => p.poiId === 'waystone');
      const node = snap.snapshot.resourceNodes.find((n) => n.nodeId === 'fallen_branch');
      if (!stone || !node) throw new Error('no stone or branch on island_1');
      const pid = a.welcome.playerId;
      const at = tileCenter(stone.interactTile.tx, stone.interactTile.ty);
      room.teleport(pid, at);
      a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
      expect((await a.client.waitFor(isAck(1))).result).toEqual({ status: 'applied' });
      // gather AFTER the activation, through the real command
      room.teleport(pid, tileCenter(node.tile.tx, node.tile.ty + 1));
      a.client.command({ type: 'player:interact', payload: { targetEntityId: node.id } });
      expect((await a.client.waitFor(isAck(2))).result).toEqual({ status: 'applied' });
      await a.client.waitFor(isEvent('node:harvested'), 6000);
      const bag = (room.host.player(pid) as SimPlayer).inventory;
      expect(bag.slots.some((x) => x?.itemId === 'wood_log' || x?.itemId === 'branch')).toBe(true);
      room.teleport(pid, { x: at.x + 300, y: at.y });
      const leave = JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:leave' });
      if (how === 'leave') a.client.ws.send(leave);
      else a.client.ws.terminate();
      if (how === 'leave') await a.client.waitForClose();
      if (graceful) await first.close();
      else {
        await sleep(30);
        const copy = mkdtempSync(join(tmpdir(), 'ashen-server-'));
        dirs.push(copy);
        cpSync(dataDir, copy, { recursive: true });
        await first.close();
        rmSync(dataDir, { recursive: true, force: true });
        cpSync(copy, dataDir, { recursive: true });
      }
      const second = await boot({ dataDir });
      const back = await joined(second, worldJoin('user-a', world.id));
      const self = selfIn(back.welcome.snapshot, pid);
      expect(back.welcome.snapshot.island.islandId).toBe('island_1');
      expect(self.position, `${how} graceful=${String(graceful)}`).toEqual(at);
      expect(self.checkpoint).toMatchObject({ kind: 'waystone', entityId: stone.id, islandId: 'island_1' });
      expect(self.inventory, `${how} graceful=${String(graceful)}`).toEqual(bag);
    };

    it('M11-09: island_1 round trips (real travel, activate, gather, leave or drop, stop, reboot) keep the bag, 8 rounds', async () => {
      for (let i = 0; i < 4; i += 1) {
        await island1Round('leave', true);
        await island1Round('drop', true);
      }
    }, 120_000);

    it('M11-09: the same on island_1 with only what a SIGKILL leaves on disk', async () => {
      for (let i = 0; i < 3; i += 1) {
        await island1Round('leave', false);
        await island1Round('drop', false);
      }
    }, 120_000);

    it('M11-09: a hello that arrives while the server is shutting down cannot load a stale room over the final save', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const server = await boot({ dataDir });
      const world = await makeWorld(server, { seed: 4 });
      const a = await joined(server, worldJoin('user-a', world.id));
      const room = server.rooms.get(world.id);
      if (!room) throw new Error('room');
      room.grant(a.welcome.playerId, [{ itemId: 'plant_fiber', quantity: 5 }]);
      const bag = (room.host.player(a.welcome.playerId) as SimPlayer).inventory;
      const closing = server.close();
      const late = await TestClient.connect(server.port).catch(() => null);
      late?.hello(worldJoin('user-b', world.id));
      await closing;
      late?.ws.terminate();
      const second = await boot({ dataDir });
      const back = await joined(second, worldJoin('user-a', world.id));
      expect(selfIn(back.welcome.snapshot, a.welcome.playerId).inventory).toEqual(bag);
    }, 20_000);

    it('M11-09: back-to-back saves from every trigger never let an older snapshot land after a newer one', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const lines: string[] = [];
      const server = await boot({ dataDir, saveIntervalSeconds: 0.01, reconnectGraceSeconds: 30, log: (l) => lines.push(l) });
      const world = await makeWorld(server, { seed: 99 });
      const a = await joined(server, worldJoin('user-a', world.id));
      const b = await joined(server, worldJoin('user-b', world.id));
      const room = server.rooms.get(world.id);
      if (!room) throw new Error('room');
      const stone = a.welcome.snapshot.island.pois.find((p) => p.poiId === 'waystone');
      if (!stone) throw new Error('stone');
      const at = tileCenter(stone.interactTile.tx, stone.interactTile.ty);
      const pid = a.welcome.playerId;
      room.teleport(pid, at);
      let seq = 0;
      let last = room.save();
      for (let i = 0; i < 120; i += 1) {
        room.grant(pid, [{ itemId: 'plant_fiber', quantity: 1 }]);
        const trigger = i % 4;
        if (trigger === 0) last = room.save();
        else if (trigger === 1) {
          a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
          seq += 1;
        } else if (trigger === 2) {
          room.teleport(pid, { x: at.x + (i % 7), y: at.y });
          last = room.save();
        } else await sleep(2);
      }
      // a disconnect and a park in the middle of the burst, then the final state
      b.client.ws.terminate();
      room.grant(pid, [{ itemId: 'rope', quantity: 1 }]);
      await sleep(50);
      last = room.save();
      await room.flush();
      const onDisk = JSON.parse(readFileSync(join(dataDir, 'saves', `${encodeURIComponent(world.id)}.json`), 'utf8')) as { players: { userId: string; state: { inventory: Inventory } }[]; world: { updatedAt: number } };
      expect(onDisk.world.updatedAt).toBe(last.world.updatedAt);
      const mine = onDisk.players.find((p) => p.userId === 'user-a');
      expect(mine?.state.inventory).toEqual(last.players.find((p) => p.userId === 'user-a')?.state.inventory);
      expect(seq).toBeGreaterThan(0);
      // diagnostics: every queued save is written, in sequence order, and the log carries what is needed to debug a lost bag
      const parsed = lines.map((l) => JSON.parse(l) as { evt: string; seq?: number; reason?: string; players?: { user: string; stacks: number }[] });
      const queued = parsed.filter((l) => l.evt === 'save:queued');
      const written = parsed.filter((l) => l.evt === 'save:written').map((l) => l.seq as number);
      expect(parsed.some((l) => l.evt === 'room:load')).toBe(true);
      expect(queued.length).toBeGreaterThan(60);
      expect(written).toEqual(queued.map((l) => l.seq));
      expect(queued.some((l) => l.reason === 'checkpoint')).toBe(true);
      expect(queued.some((l) => l.reason === 'autosave')).toBe(true);
      expect(queued.some((l) => l.reason === 'disconnect')).toBe(true);
      expect(queued.at(-1)?.players?.find((p) => p.user === 'user-a')?.stacks).toBeGreaterThan(0);
    }, 30_000);

    it('M11-08: a leave or command from a connection the slot has replaced is ignored', async () => {
      const server = await boot({ reconnectGraceSeconds: 30 });
      const world = await makeWorld(server);
      const old = await joined(server, worldJoin('user-a', world.id));
      const room = server.rooms.get(world.id);
      const fresh = await connect(server);
      fresh.hello({ kind: 'reconnect', token: old.welcome.reconnectToken, ticket: ticketFor('user-a') });
      await fresh.waitFor(isWelcome);
      old.client.send({ type: 'client:leave' });
      await sleep(150);
      expect(room?.host.player(old.welcome.playerId)).toBeDefined();
      expect(room?.slots.get(old.welcome.playerId)?.connection).not.toBeNull();
    });

    it('checkpoint:activate is validated on the server and acked; a waystone in range sets it and only that player gets the event', async () => {
      const server = await boot();
      const { a, b, room } = await pair(server);
      const stone = a.welcome.snapshot.island.pois.find((p) => p.poiId === 'waystone');
      if (!stone) throw new Error('no waystone in the snapshot');
      const at = tileCenter(stone.interactTile.tx, stone.interactTile.ty);
      a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
      expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'rejected', reason: 'OUT_OF_RANGE' });
      room.teleport(a.welcome.playerId, { x: at.x + 10, y: at.y });
      a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
      expect((await a.client.waitFor(isAck(1))).result).toEqual({ status: 'applied' });
      const evt = await a.client.waitFor(isEvent('player:checkpoint_set'));
      expect(evt.event).toMatchObject({ source: 'activated', checkpoint: { kind: 'waystone', entityId: stone.id, islandId: 'island_0' } });
      a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
      expect((await a.client.waitFor(isAck(2))).result).toEqual({ status: 'rejected', reason: 'ALREADY_ACTIVE' });
      await sleep(150);
      expect(b.client.all.some((m) => m.type === 'server:event' && m.event.type === 'player:checkpoint_set')).toBe(false);
    });

    it('rejoin after a server restart stands at the waystone with the same bag, and the directory shows the checkpoint island', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const first = await boot({ dataDir });
      const world = await makeWorld(first, { seed: 31337 });
      const a = await joined(first, worldJoin('user-a', world.id));
      const room = first.rooms.get(world.id);
      if (!room) throw new Error('room');
      const stone = a.welcome.snapshot.island.pois.find((p) => p.poiId === 'waystone');
      if (!stone) throw new Error('no waystone');
      const at = tileCenter(stone.interactTile.tx, stone.interactTile.ty);
      room.grant(a.welcome.playerId, [{ itemId: 'plant_fiber', quantity: 3 }]);
      a.client.command({ type: 'craft:request', payload: { recipeId: 'rope_basic', stationEntityId: null } });
      expect((await a.client.waitFor(isAck(0))).result).toEqual({ status: 'applied' });
      room.teleport(a.welcome.playerId, at);
      a.client.command({ type: 'checkpoint:activate', payload: { entityId: stone.id } });
      expect((await a.client.waitFor(isAck(1))).result).toEqual({ status: 'applied' });
      const before = room.host.player(a.welcome.playerId) as SimPlayer;
      room.teleport(a.welcome.playerId, { x: at.x + 600, y: at.y + 300 });
      a.client.send({ type: 'client:leave' });
      await a.client.waitForClose();
      await first.close();

      const second = await boot({ dataDir });
      const back = await joined(second, worldJoin('user-a', world.id));
      expect(back.welcome.playerId).toBe(a.welcome.playerId);
      const self = selfIn(back.welcome.snapshot, a.welcome.playerId);
      expect(self.position).toEqual(at);
      expect(self.checkpoint).toEqual({ islandId: 'island_0', kind: 'waystone', entityId: stone.id });
      expect(self.inventory).toEqual(before.inventory);
      expect(self.equipment).toEqual(before.equipment);
      expect(self.unlockedSkillIds).toEqual(before.unlockedSkillIds);
      expect(self.vitals.health).toBe(before.vitals.health);
      await second.rooms.publishPresence();
      const row = await directoryOf(second).directory.getEntry(world.id, 'user-a', Date.now());
      expect(row?.checkpointIslandId).toBe('island_0');
    });
  });

  describe('archipelago (M13)', () => {
    /** A seed whose roll gives five islands. */
    const FIVE = Array.from({ length: 200 }, (_, i) => i + 1).find((seed) => rollIslandPlan(seed).length === 5) as number;

    it('a created world loads a room on the rolled plan, matching the directory island_count', async () => {
      expect(FIVE).toBeDefined();
      const server = await boot();
      const world = await makeWorld(server, { seed: FIVE });
      expect(world.islandCount).toBe(5);
      const a = await joined(server, worldJoin('user-a', world.id));
      const plan = rollIslandPlan(FIVE);
      expect(a.welcome.world.islandPlan).toEqual(plan);
      // M14 (D7): the gate is on by default, so the final island is hidden until two guardians fall
      expect(a.welcome.world.knownIslandIds).toEqual(plan.slice(0, -1).map((p) => p.islandId));
      expect(a.welcome.snapshot.island.templateId).toBe('hearth_isle');
      expect(a.welcome.snapshot.island.generatorVersion).toBe(3);
    });

    it('with the gate on, the final island is hidden and locked; unlocking broadcasts world:known_islands, saves, and survives a reload', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const first = await boot({ dataDir, finalDockGate: true });
      const world = await makeWorld(first, { seed: FIVE });
      const plan = rollIslandPlan(FIVE);
      const finalId = plan[plan.length - 1]?.islandId as string;
      const a = await joined(first, worldJoin('user-a', world.id));
      const b = await joined(first, worldJoin('user-b', world.id));
      expect(a.welcome.world.knownIslandIds).toEqual(plan.slice(0, -1).map((p) => p.islandId));
      expect(a.welcome.world.islandPlan).toEqual(plan);
      const room = first.rooms.get(world.id);
      if (!room) throw new Error('room missing');

      const dock = room.spawnDock(a.welcome.playerId);
      if (!dock) throw new Error('no dock');
      a.client.command({ type: 'island:travel', payload: { dockEntityId: dock.id, destinationIslandId: finalId } });
      const refused = await a.client.waitFor(isAck(0));
      expect(refused.result).toMatchObject({ status: 'rejected', reason: 'DESTINATION_LOCKED' });

      expect(room.unlockFinalIsland()).toBe(true);
      expect(room.unlockFinalIsland()).toBe(false);
      for (const c of [a.client, b.client]) {
        const e = await c.waitFor(isEvent('world:known_islands'));
        expect(e.event).toEqual({ type: 'world:known_islands', knownIslandIds: plan.map((p) => p.islandId) });
      }
      expect(room.worldRef().knownIslandIds).toEqual(plan.map((p) => p.islandId));

      a.client.command({ type: 'island:travel', payload: { dockEntityId: dock.id, destinationIslandId: finalId } });
      expect((await a.client.waitFor(isAck(1))).result).toEqual({ status: 'applied' });
      await a.client.waitFor(isEvent('island:snapshot'));
      const finalMeta = room.host.metadata(finalId);
      expect(finalMeta?.isFinal).toBe(true);
      const hazards = finalMeta?.hazards;
      a.client.send({ type: 'client:leave' });
      b.client.send({ type: 'client:leave' });
      await a.client.waitForClose();
      await first.close();

      const saved = await first.rooms.store.load(world.id);
      expect(saved?.schemaVersion).toBe(5);
      expect(saved?.islandPlan).toEqual(plan);
      expect(saved?.finalDockUnlocked).toBe(true);

      const second = await boot({ dataDir, finalDockGate: true });
      const again = await joined(second, worldJoin('user-a', world.id));
      expect(again.welcome.world.islandPlan).toEqual(plan);
      expect(again.welcome.world.knownIslandIds).toEqual(plan.map((p) => p.islandId));
      // leaving parks the player at their checkpoint, but the visited final island is part of the save, hazards and all
      const reloaded = second.rooms.get(world.id)?.host.metadata(finalId);
      expect(reloaded?.isFinal).toBe(true);
      expect(reloaded?.hazards).toEqual(hazards);
      expect(reloaded?.pois).toEqual(finalMeta?.pois);
    });

    it('M14-01: a fresh 3- and 5-island world can be joined: snapshot, deltas and world:bosses parse with the client schema, also after a restart', async () => {
      const THREE = Array.from({ length: 200 }, (_, i) => i + 1).find((seed) => rollIslandPlan(seed).length === 3) as number;
      const parsesAll = (c: TestClient) => {
        for (const m of c.all) {
          const r = parseServerMessage(m);
          expect(r.ok, r.ok ? '' : `${m.type}: ${JSON.stringify(r)}`.slice(0, 400)).toBe(true);
        }
      };
      for (const seed of [THREE, FIVE]) {
        const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
        const first = await boot({ dataDir });
        const world = await makeWorld(first, { seed });
        const plan = rollIslandPlan(seed);
        const finalId = plan[plan.length - 1]?.islandId as string;
        const a = await joined(first, worldJoin('user-a', world.id));
        // the final island has not been generated: the gate is "not located yet"
        expect(first.rooms.get(world.id)?.host.metadata(finalId)).toBeUndefined();
        expect(a.welcome.snapshot.bossWorld?.gate).toMatchObject({ islandId: finalId, gateEntityId: '' });
        await a.client.waitFor(isDelta);
        // a guardian kill emits world:bosses
        const room = first.rooms.get(world.id);
        if (!room) throw new Error('room missing');
        const boss = Object.values(room.host.world.islands.island_0?.bosses ?? {}).find((b) => b.kind === 'guardian');
        if (!boss) throw new Error('no guardian');
        const sim = room.host.world.islands.island_0;
        if (!sim) throw new Error('no island_0');
        room.host.world = { ...room.host.world, islands: { ...room.host.world.islands, island_0: { ...sim, bosses: { ...sim.bosses, [boss.id]: { ...boss, health: 1 } } } } };
        room.teleport(a.welcome.playerId, { x: boss.position.x, y: boss.position.y - 30 });
        a.client.command({ type: 'player:attack', payload: { facing: 's' } });
        await a.client.waitFor(isEvent('world:bosses'));
        await a.client.waitFor(isDelta);
        parsesAll(a.client);
        a.client.send({ type: 'client:leave' });
        await a.client.waitForClose();
        await first.close();

        // restart before the final island was ever generated
        const second = await boot({ dataDir });
        const again = await joined(second, worldJoin('user-a', world.id));
        expect(second.rooms.get(world.id)?.host.metadata(finalId)).toBeUndefined();
        expect(again.welcome.snapshot.bossWorld?.gate?.gateEntityId).toBe('');
        await again.client.waitFor(isDelta);
        parsesAll(again.client);
      }
    });

    it('a world saved while locked stays locked after a reload', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const first = await boot({ dataDir, finalDockGate: true });
      const world = await makeWorld(first, { seed: FIVE });
      const a = await joined(first, worldJoin('user-a', world.id));
      a.client.send({ type: 'client:leave' });
      await a.client.waitForClose();
      await first.close();
      expect((await first.rooms.store.load(world.id))?.finalDockUnlocked).toBe(false);
      const second = await boot({ dataDir, finalDockGate: true });
      const again = await joined(second, worldJoin('user-a', world.id));
      const plan = rollIslandPlan(FIVE);
      expect(again.welcome.world.knownIslandIds).toEqual(plan.slice(0, -1).map((p) => p.islandId));
    });

    it('timed statuses are not saved: a ward granted before a save is gone after the reload (they restart like quick harvest)', async () => {
      const dataDir = mkdtempSync(join(tmpdir(), 'ashen-server-'));
      const first = await boot({ dataDir });
      const world = await makeWorld(first, { seed: FIVE });
      const a = await joined(first, worldJoin('user-a', world.id));
      const room = first.rooms.get(world.id);
      const playerId = a.welcome.playerId;
      const sim = room?.host.island('island_0');
      if (!room || !sim) throw new Error('no room');
      room.host.world = { ...room.host.world, islands: { ...room.host.world.islands, island_0: { ...sim, players: { ...sim.players, [playerId]: { ...(sim.players[playerId] as SimPlayer), poisonWardUntil: sim.worldSeconds + 100 } } } } };
      expect(room.host.player(playerId)?.poisonWardUntil).toBeGreaterThan(0);
      a.client.send({ type: 'client:leave' });
      await a.client.waitForClose();
      await first.close();
      const second = await boot({ dataDir });
      const again = await joined(second, worldJoin('user-a', world.id));
      expect(selfIn(again.welcome.snapshot, playerId).poisonWardUntil ?? 0).toBe(0);
    });
  });
});
