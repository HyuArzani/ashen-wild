import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { tileCenter, type Inventory, type SimPlayer } from '@ashen/game-core';
import { PROTOCOL_VERSION, type ClientMessage, type IslandSnapshot, type JoinRequest, type PlayerCommand, type ServerMessage } from '@ashen/protocol';
import { signTicket } from '@ashen/accounts';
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
const TEMPLATE = 'hearth_isle';
const SECRET = 'test-ticket-secret-at-least-32-characters-long';
const ticketFor = (userId: string, now = Date.now()): string =>
  signTicket({ userId, displayName: userId, characterId: 'rowan', isGuest: false }, SECRET, now).ticket;
const createJoin = (userId: string, seed = SEED): JoinRequest => ({ kind: 'create', ticket: ticketFor(userId), seed, templateId: TEMPLATE });
const codeJoin = (userId: string, code: string): JoinRequest => ({ kind: 'code', ticket: ticketFor(userId), code });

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

  const boot = async (opts: Partial<ServerOptions> = {}): Promise<RunningServer> => {
    const dataDir = opts.dataDir ?? mkdtempSync(join(tmpdir(), 'ashen-server-'));
    dirs.push(dataDir);
    const server = await startServer({ port: 0, dataDir, emptyRoomUnloadSeconds: 60, ticketSecret: SECRET, ...opts });
    servers.push(server);
    return server;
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
    const a = await joined(server, createJoin('user-a', seed));
    const b = await joined(server, codeJoin('user-b', a.welcome.joinCode));
    const room = server.rooms.get(a.welcome.joinCode);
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
    const expired = signTicket({ userId: 'user-e', displayName: 'e', characterId: 'rowan', isGuest: false }, SECRET, Date.now() - 120_000).ticket;
    const wrongKey = signTicket({ userId: 'user-w', displayName: 'w', characterId: 'rowan', isGuest: false }, 'another-secret-that-is-32-chars-long!!').ticket;
    const [h, p, s] = ticketFor('user-t').split('.') as [string, string, string];
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), userId: 'victim' })).toString('base64url');
    for (const ticket of [expired, wrongKey, `${h}.${forged}.${s}`, 'garbage']) {
      const c = await connect(server);
      c.hello({ kind: 'create', ticket, seed: SEED, templateId: TEMPLATE });
      expect(await c.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'UNAUTHENTICATED', fatal: true });
    }
    expect(server.rooms.size).toBe(0);
  });

  it('derives identity only from the ticket: client-sent userId, name and character are ignored (06 s5 scenario 15)', async () => {
    const server = await boot();
    const c = await connect(server);
    c.raw(JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION, join: { kind: 'create', ticket: ticketFor('user-real'), seed: SEED, templateId: TEMPLATE, userId: 'user-evil', displayName: 'Evil', characterId: 'mira' } }));
    const welcome = await c.waitFor(isWelcome);
    expect(selfIn(welcome.snapshot, welcome.playerId)).toMatchObject({ userId: 'user-real', displayName: 'user-real', characterId: 'rowan' });
  });

  it('refuses a second live connection for the same account but lets the reconnect token resume', async () => {
    const server = await boot();
    const a = await joined(server, createJoin('user-a'));
    const dup = await connect(server);
    dup.hello(codeJoin('user-a', a.welcome.joinCode));
    expect(await dup.waitFor((m) => m.type === 'server:error')).toMatchObject({ code: 'ALREADY_CONNECTED', fatal: true });
    expect(server.rooms.get(a.welcome.joinCode)?.slots.size).toBe(1);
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
    const a = await joined(server, createJoin('user-a'));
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

    bad.hello(createJoin('user-x'), PROTOCOL_VERSION + 1);
    const mismatch = await bad.waitFor((m) => m.type === 'server:error' && m.code === 'PROTOCOL_MISMATCH');
    expect(mismatch).toMatchObject({ fatal: true });
    await bad.waitForClose();

    const res = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(await res.json()).toEqual({ ok: true, rooms: 0, protocolVersion: PROTOCOL_VERSION });
  });

  it('create + join by code share a room, see each other, and get deltas with their own self', async () => {
    const server = await boot();
    const { a, b } = await pair(server);
    expect(b.welcome.joinCode).toBe(a.welcome.joinCode);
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

    const rejoin = await joined(server, codeJoin('user-a', a.welcome.joinCode));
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
    const resumed = await joined(second, createJoin('user-a', 777));
    expect(resumed.welcome.world.id).toBe(a.welcome.world.id);
    expect(resumed.welcome.playerId).toBe(a.welcome.playerId);
    const self = selfIn(resumed.welcome.snapshot, a.welcome.playerId);
    expect(count(self.inventory, 'rope')).toBe(1);
    expect(resumed.welcome.snapshot.players).toHaveLength(1);
    expect(second.rooms.get(resumed.welcome.joinCode)?.slots.size).toBe(2);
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
    expect(a.client.all.some((m) => m.type === 'server:event' && m.event.type === 'world:saved')).toBe(true);
  });

  it('limits lobby creation per address and caps loaded rooms (04 §10)', async () => {
    const server = await boot({ maxRoomCreatesPerMinute: 2, maxRooms: 3 });
    const first = await connect(server);
    first.hello(createJoin('user-l1', 1001));
    await first.waitFor((m) => m.type === 'server:welcome');
    const second = await connect(server);
    second.hello(createJoin('user-l2', 1002));
    await second.waitFor((m) => m.type === 'server:welcome');

    const third = await connect(server);
    third.hello(createJoin('user-l3', 1003));
    const limited = await third.waitFor((m) => m.type === 'server:error');
    expect(limited).toMatchObject({ code: 'RATE_LIMITED', fatal: true });
    await third.waitForClose();

    // re-creating an already loaded world is a resume, not a new lobby: never limited
    const resume = await connect(server);
    resume.hello(createJoin('user-l4', 1001));
    await resume.waitFor((m) => m.type === 'server:welcome');

    const res = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(await res.json()).toMatchObject({ rooms: 2 });
  });
});
