import { randomInt } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { SIMULATION } from '@ashen/game-core';
import type { IslandTemplateId } from '@ashen/game-data';
import { ticketSecretFromEnv, verifyTicket } from '@ashen/accounts';
import { PROTOCOL_VERSION, type JoinRequest, type ServerErrorCode } from '@ashen/protocol';
import { WebSocketServer } from 'ws';
import { ClientConnection } from './connection';
import { createWindowLimiter, type WindowLimiter } from './limits';
import { Room, worldIdFor, type RoomPolicy, type Slot } from './room';
import { createFileWorldStore, type WorldStore } from './store';

/**
 * WebSocket front door (ADR 0001): hello handshake, protocol version gate,
 * room lookup by join code or reconnect token, and a /health endpoint on
 * the same port.
 */

const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateJoinCode(): string {
  let code = '';
  for (let i = 0; i < 6; i += 1) code += JOIN_CODE_ALPHABET[randomInt(JOIN_CODE_ALPHABET.length)];
  return code;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  /** Loads in flight, keyed by world id, so two hosts of the same world share one room. */
  private readonly loading = new Map<string, Promise<Room>>();
  /** Final saves of unloaded rooms, awaited before the same world is loaded again. */
  private readonly closing = new Map<string, Promise<void>>();

  constructor(
    readonly store: WorldStore,
    readonly policy: RoomPolicy,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  list(): Room[] {
    return [...this.rooms.values()];
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  /** Creates a room for the world, or returns the already loaded room for the same template and seed. */
  async create(seed: number, templateId: IslandTemplateId, hostUserId: string): Promise<Room> {
    const existing = this.list().find((r) => r.seed === seed && r.templateId === templateId);
    if (existing) return existing;
    const key = worldIdFor(templateId, seed);
    const inflight = this.loading.get(key);
    if (inflight) return inflight;
    const load = (async (): Promise<Room> => {
      await this.closing.get(key);
      const saved = await this.store.load(templateId, seed);
      let code = generateJoinCode();
      while (this.rooms.has(code)) code = generateJoinCode();
      const room = new Room({
        code,
        seed,
        templateId,
        store: this.store,
        loaded: saved,
        hostUserId,
        policy: this.policy,
        onUnload: (r, closed) => {
          this.rooms.delete(r.code);
          this.trackClosing(key, closed);
        },
      });
      this.rooms.set(code, room);
      return room;
    })();
    this.loading.set(key, load);
    try {
      return await load;
    } finally {
      this.loading.delete(key);
    }
  }

  private trackClosing(key: string, closed: Promise<void>): void {
    this.closing.set(key, closed);
    void closed.finally(() => {
      if (this.closing.get(key) === closed) this.closing.delete(key);
    });
  }

  findByToken(token: string): { room: Room; slot: Slot } | undefined {
    for (const room of this.rooms.values()) {
      const slot = room.findSlotByToken(token);
      if (slot) return { room, slot };
    }
    return undefined;
  }

  /** Saves and stops every room, resolving once every final save is written. */
  async closeAll(): Promise<void> {
    const closes = [...this.rooms.values()].map((room) => room.close());
    this.rooms.clear();
    await Promise.all([...closes, ...this.closing.values()]);
  }
}

export interface ServerOptions {
  port: number;
  /** World persistence; the server owns it and closes it on shutdown. Defaults to JSON files under `dataDir`. */
  store?: WorldStore;
  /** Used only when no `store` is given. Defaults to ASHEN_DATA_DIR or apps/game-server/data. */
  dataDir?: string;
  reconnectGraceSeconds?: number;
  emptyRoomUnloadSeconds?: number;
  saveIntervalSeconds?: number;
  helloTimeoutMs?: number;
  /** Lobby creation limit per remote address per minute (04 §10). */
  maxRoomCreatesPerMinute?: number;
  /** Hard cap on loaded rooms; creates beyond it are refused. */
  maxRooms?: number;
  /** HMAC secret for sign-in tickets. Defaults to ASHEN_TICKET_SECRET (required in production). */
  ticketSecret?: string;
}

export interface RunningServer {
  port: number;
  rooms: RoomManager;
  close(): Promise<void>;
}

export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../data', import.meta.url));

type Admission = { ok: true } | { ok: false; code: ServerErrorCode; message: string };

interface AdmitContext {
  rooms: RoomManager;
  createLimiter: WindowLimiter;
  maxRooms: number;
  address: string;
  ticketSecret: string;
}

async function admit({ rooms, createLimiter, maxRooms, address, ticketSecret }: AdmitContext, join: JoinRequest, conn: ClientConnection): Promise<Admission> {
  // identity comes only from a verified ticket; nothing else the client sent is read (04 §13)
  const identity = verifyTicket(join.ticket, ticketSecret);
  if (!identity) return { ok: false, code: 'UNAUTHENTICATED', message: 'sign-in ticket is missing, invalid or expired; sign in again' };
  if (join.kind === 'reconnect') {
    const found = rooms.findByToken(join.token);
    if (!found || found.slot.parked) return { ok: false, code: 'RECONNECT_EXPIRED', message: 'reconnect token is unknown or its grace period has expired' };
    // the token is bound to the account that owns the slot
    if (found.slot.userId !== identity.userId) return { ok: false, code: 'UNAUTHENTICATED', message: 'this reconnect token belongs to another account' };
    found.room.reconnect(found.slot, conn);
    return { ok: true };
  }
  // world-id joins land in the M10 build phase; the contract is in @ashen/protocol
  if (join.kind === 'world') return { ok: false, code: 'WORLD_NOT_FOUND', message: 'world joins are not implemented yet' };
  if (join.kind === 'create' && !rooms.list().some((r) => r.seed === join.seed && r.templateId === join.templateId)) {
    if (rooms.size >= maxRooms) return { ok: false, code: 'RATE_LIMITED', message: 'the server has no free rooms right now' };
    if (!createLimiter.allow(address, Date.now())) return { ok: false, code: 'RATE_LIMITED', message: 'too many worlds created from this address; wait a minute' };
  }
  let room: Room | undefined;
  try {
    room = join.kind === 'create' ? await rooms.create(join.seed, join.templateId, identity.userId) : rooms.get(join.code);
  } catch (err) {
    console.error('world load failed:', err instanceof Error ? err.message : err);
    return { ok: false, code: 'INTERNAL', message: 'the world could not be loaded; try again shortly' };
  }
  // the socket may have gone away while the world was loading
  if (!conn.isOpen) return { ok: true };
  if (!room) return { ok: false, code: 'ROOM_NOT_FOUND', message: `no room with code ${join.kind === 'code' ? join.code : ''}` };
  if (room.isConnected(identity.userId)) return { ok: false, code: 'ALREADY_CONNECTED', message: 'this account is already connected to this world' };
  const result = room.join({ userId: identity.userId, displayName: identity.displayName, characterId: identity.characterId }, conn);
  if (!result.ok) return { ok: false, code: result.code, message: 'room already has the maximum number of players' };
  return { ok: true };
}

function health(rooms: RoomManager, req: IncomingMessage, res: ServerResponse): void {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, protocolVersion: PROTOCOL_VERSION }));
    return;
  }
  res.writeHead(404);
  res.end();
}

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  const policy: RoomPolicy = {
    reconnectGraceSeconds: opts.reconnectGraceSeconds ?? SIMULATION.reconnectGraceSeconds,
    emptyRoomUnloadSeconds: opts.emptyRoomUnloadSeconds ?? SIMULATION.emptyRoomUnloadSeconds,
    saveIntervalSeconds: opts.saveIntervalSeconds ?? 30,
  };
  const helloTimeoutMs = opts.helloTimeoutMs ?? 5000;
  const rooms = new RoomManager(opts.store ?? createFileWorldStore(opts.dataDir ?? process.env.ASHEN_DATA_DIR ?? DEFAULT_DATA_DIR), policy);
  const http: Server = createServer((req, res) => health(rooms, req, res));
  const wss = new WebSocketServer({ server: http });

  const createLimiter = createWindowLimiter(opts.maxRoomCreatesPerMinute ?? 5, 60_000);
  const maxRooms = opts.maxRooms ?? 200;
  const ticketSecret = opts.ticketSecret ?? ticketSecretFromEnv();
  const pruneTimer = setInterval(() => createLimiter.prune(Date.now()), 60_000);
  pruneTimer.unref();

  wss.on('connection', (socket, req) => {
    const address = req.socket.remoteAddress ?? 'unknown';
    const conn = new ClientConnection(socket);
    const helloTimer = setTimeout(() => {
      conn.send({ type: 'server:error', code: 'INVALID_MESSAGE', message: 'expected client:hello within 5 s', fatal: true });
      conn.close(4000, 'hello timeout');
    }, helloTimeoutMs);
    conn.onClose(() => clearTimeout(helloTimer));
    conn.onMessage((msg) => {
      if (msg.type !== 'client:hello') {
        conn.send({ type: 'server:error', code: 'INVALID_MESSAGE', message: 'first message must be client:hello', fatal: true });
        conn.close(4000, 'expected hello');
        return;
      }
      clearTimeout(helloTimer);
      if (msg.protocolVersion !== PROTOCOL_VERSION) {
        conn.send({ type: 'server:error', code: 'PROTOCOL_MISMATCH', message: `server speaks protocol v${PROTOCOL_VERSION}, client sent v${msg.protocolVersion}`, fatal: true });
        conn.close(4001, 'protocol mismatch');
        return;
      }
      void admit({ rooms, createLimiter, maxRooms, address, ticketSecret }, msg.join, conn).then((admission) => {
        if (admission.ok) return;
        conn.send({ type: 'server:error', code: admission.code, message: admission.message, fatal: true });
        conn.close(4002, admission.code);
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(opts.port, () => resolve());
  });
  const port = (http.address() as AddressInfo).port;

  return {
    port,
    rooms,
    close: async () => {
      clearInterval(pruneTimer);
      await rooms.closeAll();
      await rooms.store.close();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
