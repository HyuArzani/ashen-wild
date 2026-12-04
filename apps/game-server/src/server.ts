import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SIMULATION } from '@ashen/game-core';
import { PRESENCE_INTERVAL_MS, resolveDataDir, ticketSecretFromEnv, verifyTicket, type PresenceStore, type SatchelStore, type WorldAccess, type WorldRecord } from '@ashen/accounts';
import { PROTOCOL_VERSION, type JoinRequest, type Satchel, type ServerErrorCode } from '@ashen/protocol';
import { WebSocketServer } from 'ws';
import { ClientConnection } from './connection';
import { Room, type RoomPolicy, type Slot } from './room';
import { fileStores, type ServerStores } from './store-config';
import type { WorldSaveStore } from './store';
import { TransferCoordinator } from './transfers';

/**
 * WebSocket front door (ADR 0001): hello handshake, protocol version gate,
 * room lookup by directory world id or reconnect token, and a /health
 * endpoint on the same port. Membership, ban and the player cap are checked
 * here at hello (04 §14); the HTTP join check is advisory.
 */

/** Every world starts on the first island of the plan (02 §Islands). */
const START_TEMPLATE = 'hearth_isle';

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  /** Loads in flight, keyed by world id, so two hellos for the same world share one room. */
  private readonly loading = new Map<string, Promise<Room>>();
  private shuttingDown = false;
  /** Final saves of unloaded rooms, awaited before the same world is loaded again. */
  private readonly closing = new Map<string, Promise<void>>();
  private readonly presenceTimer: NodeJS.Timeout;

  constructor(
    readonly store: WorldSaveStore,
    readonly policy: RoomPolicy,
    private readonly presence: PresenceStore,
    readonly transfers: TransferCoordinator,
  ) {
    this.presenceTimer = setInterval(() => void this.publishPresence(), PRESENCE_INTERVAL_MS);
    this.presenceTimer.unref();
  }

  get size(): number {
    return this.rooms.size;
  }

  list(): Room[] {
    return [...this.rooms.values()];
  }

  get(worldId: string): Room | undefined {
    return this.rooms.get(worldId);
  }

  /**
   * Returns the room for a directory world, loading it on first use: from its
   * save, or generated deterministically from the stored seed when none exists.
   */
  async load(world: WorldRecord): Promise<Room> {
    // a room created from disk while the old one is still writing its final save could later overwrite it with older state (M11-09)
    if (this.shuttingDown) throw new Error('server is shutting down');
    const existing = this.rooms.get(world.id);
    if (existing) return existing;
    const inflight = this.loading.get(world.id);
    if (inflight) return inflight;
    const load = (async (): Promise<Room> => {
      await this.closing.get(world.id);
      // a prepared transfer of this world belongs to a dead room (none is loaded): resolve it against the save before the room reads it
      await this.transfers.recover({ worldId: world.id });
      const saved = await this.store.load(world.id);
      const room = new Room({
        worldId: world.id,
        name: world.name,
        code: world.code,
        seed: world.seed,
        maxPlayers: world.maxPlayers,
        templateId: START_TEMPLATE,
        store: this.store,
        transfers: this.transfers,
        publishSatchel: (userId, satchel, from) => {
          for (const other of this.rooms.values()) if (other !== from) other.pushSatchel(userId, satchel);
        },
        loaded: saved,
        hostUserId: world.ownerUserId,
        policy: this.policy,
        onActivity: (r, userId) => void this.publishRoom(r, [userId]),
        onUnload: (r, closed) => {
          this.rooms.delete(r.worldId);
          this.trackClosing(r.worldId, closed.then(() => this.presence.clearPresence(r.worldId)).catch((err: unknown) => console.error('presence clear failed:', err instanceof Error ? err.message : err)));
        },
      });
      this.rooms.set(world.id, room);
      void this.publishRoom(room);
      return room;
    })();
    this.loading.set(world.id, load);
    try {
      return await load;
    } finally {
      this.loading.delete(world.id);
    }
  }

  private async publishRoom(room: Room, also: readonly string[] = []): Promise<void> {
    const now = Date.now();
    try {
      // online = connected players; seats held only for the reconnect grace do not count (M10-01)
      await this.presence.recordPresence(room.worldId, room.connectedSlots.length, now);
      await this.presence.recordCheckpoints(room.worldId, room.checkpointIslands());
      await this.presence.touchPlayed(room.worldId, [...new Set([...room.connectedSlots.map((s) => s.userId), ...also])], now);
    } catch (err) {
      console.error(`presence write failed for ${room.worldId}:`, err instanceof Error ? err.message : err);
    }
  }

  /** Every PRESENCE_INTERVAL_MS: online seat count and last-played stamps for each loaded room. */
  async publishPresence(): Promise<void> {
    await Promise.all(this.list().map((room) => this.publishRoom(room)));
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

  /** Saves and stops every room, clears presence, resolving once every final save is written. */
  async closeAll(): Promise<void> {
    this.shuttingDown = true;
    clearInterval(this.presenceTimer);
    // rooms still loading finish first so they are closed with the rest, never left running after the final saves
    await Promise.allSettled([...this.loading.values()]);
    const rooms = [...this.rooms.values()];
    const closes = rooms.map((room) => room.close());
    this.rooms.clear();
    await Promise.all([...closes, ...this.closing.values()]);
    await Promise.all(rooms.map((room) => this.presence.clearPresence(room.worldId).catch(() => undefined)));
  }
}

export interface ServerOptions {
  port: number;
  /** Interface to bind; omitted means all interfaces (production). Tests pass 127.0.0.1 so a loopback-only listener of another process cannot share their ephemeral port (M12-09). */
  host?: string;
  /** Saves, directory access and presence; the server owns them and closes them on shutdown. Defaults to JSON files under `dataDir`. */
  stores?: ServerStores;
  /** Used only when no `stores` are given. Defaults to ASHEN_DATA_DIR or `.ashen-data` at the repo root. */
  dataDir?: string;
  reconnectGraceSeconds?: number;
  emptyRoomUnloadSeconds?: number;
  saveIntervalSeconds?: number;
  /** Receives one JSON line per world save and load; defaults to console.log. */
  log?: (line: string) => void;
  /** Test hook (crash injection), awaited at each satchel transfer step. */
  onTransferStep?: RoomPolicy['onTransferStep'];
  helloTimeoutMs?: number;
  /** Hard cap on loaded rooms; loading a further world is refused. */
  maxRooms?: number;
  /** HMAC secret for sign-in tickets. Defaults to ASHEN_TICKET_SECRET (required in production). */
  ticketSecret?: string;
  /** M13 test hook: lock the final island's dock until `Room.unlockFinalIsland()` (the product turns the gate on in M14). */
  finalDockGate?: boolean;
}

export interface RunningServer {
  port: number;
  rooms: RoomManager;
  close(): Promise<void>;
}

type Admission = { ok: true } | { ok: false; code: ServerErrorCode; message: string };

interface AdmitContext {
  rooms: RoomManager;
  access: WorldAccess;
  satchels: SatchelStore;
  maxRooms: number;
  ticketSecret: string;
}

async function readSatchel(satchels: SatchelStore, userId: string): Promise<Satchel | null> {
  try {
    return { slots: await satchels.readSatchel(userId) };
  } catch (err) {
    console.error('satchel read failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function admit({ rooms, access, satchels, maxRooms, ticketSecret }: AdmitContext, join: JoinRequest, conn: ClientConnection): Promise<Admission> {
  // identity comes only from a verified ticket; nothing else the client sent is read (04 §13)
  const identity = verifyTicket(join.ticket, ticketSecret);
  if (!identity) return { ok: false, code: 'UNAUTHENTICATED', message: 'sign-in ticket is missing, invalid or expired; sign in again' };
  if (join.kind === 'reconnect') {
    const found = rooms.findByToken(join.token);
    if (!found || found.slot.parked) return { ok: false, code: 'RECONNECT_EXPIRED', message: 'reconnect token is unknown or its grace period has expired' };
    // the token is bound to the account that owns the slot
    if (found.slot.userId !== identity.userId) return { ok: false, code: 'UNAUTHENTICATED', message: 'this reconnect token belongs to another account' };
    const satchel = await readSatchel(satchels, identity.userId);
    if (!satchel) return { ok: false, code: 'INTERNAL', message: 'your satchel could not be read; try again shortly' };
    found.room.reconnect(found.slot, conn, satchel);
    return { ok: true };
  }
  if (join.kind !== 'world') return { ok: false, code: 'INVALID_MESSAGE', message: 'join kind is no longer supported; join a world by id' };
  const world = await access.findWorld(join.worldId);
  if (!world) return { ok: false, code: 'WORLD_NOT_FOUND', message: 'that world does not exist' };
  const member = await access.getMember(world.id, identity.userId);
  if (!member) return { ok: false, code: 'NOT_A_MEMBER', message: 'join this world from the directory first' };
  if (member.bannedAt !== null) return { ok: false, code: 'BANNED', message: 'you are banned from this world' };
  if (!rooms.get(world.id) && rooms.size >= maxRooms) return { ok: false, code: 'RATE_LIMITED', message: 'the server has no free rooms right now' };
  let room: Room;
  try {
    room = await rooms.load(world);
  } catch (err) {
    console.error('world load failed:', err instanceof Error ? err.message : err);
    return { ok: false, code: 'INTERNAL', message: 'the world could not be loaded; try again shortly' };
  }
  // the socket may have gone away while the world was loading
  if (!conn.isOpen) return { ok: true };
  if (room.isConnected(identity.userId)) return { ok: false, code: 'ALREADY_CONNECTED', message: 'this account is already connected to this world' };
  // the character comes from the membership row, never from the ticket; the seat check inside join() is synchronous, so it is the authority for the last slot
  const satchel = await readSatchel(satchels, identity.userId);
  if (!satchel) return { ok: false, code: 'INTERNAL', message: 'your satchel could not be read; try again shortly' };
  if (!conn.isOpen) return { ok: true };
  if (room.isConnected(identity.userId)) return { ok: false, code: 'ALREADY_CONNECTED', message: 'this account is already connected to this world' };
  const result = room.join({ userId: identity.userId, displayName: identity.displayName, characterId: member.characterId, satchel }, conn);
  if (!result.ok) return { ok: false, code: result.code, message: `this world is full (${room.maxPlayers} of ${room.maxPlayers} players are in it)` };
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
    log: opts.log ?? ((line) => console.log(line)),
    ...(opts.onTransferStep ? { onTransferStep: opts.onTransferStep } : {}),
    ...(opts.finalDockGate === undefined ? {} : { finalDockGate: opts.finalDockGate }),
  };
  const helloTimeoutMs = opts.helloTimeoutMs ?? 5000;
  const stores = opts.stores ?? fileStores(opts.dataDir ?? resolveDataDir());
  const transfers = new TransferCoordinator(stores.satchels, stores.saves, policy.log);
  // crash recovery before any socket is accepted (M12): resolve every prepared transfer against its world save
  const recovered = await transfers.recover();
  if (recovered.committed + recovered.aborted > 0) policy.log?.(JSON.stringify({ evt: 'transfer:startup_recovery', ...recovered }));
  const rooms = new RoomManager(stores.saves, policy, stores.presence, transfers);
  const http: Server = createServer((req, res) => health(rooms, req, res));
  const wss = new WebSocketServer({ server: http });

  const maxRooms = opts.maxRooms ?? 200;
  const ticketSecret = opts.ticketSecret ?? ticketSecretFromEnv();

  wss.on('connection', (socket) => {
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
      void admit({ rooms, access: stores.access, satchels: stores.satchels, maxRooms, ticketSecret }, msg.join, conn).then((admission) => {
        if (admission.ok) return;
        conn.send({ type: 'server:error', code: admission.code, message: admission.message, fatal: true });
        conn.close(4002, admission.code);
      });
    });
  });

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    if (opts.host) http.listen(opts.port, opts.host, () => resolve());
    else http.listen(opts.port, () => resolve());
  });
  const port = (http.address() as AddressInfo).port;

  return {
    port,
    rooms,
    close: async () => {
      await rooms.closeAll();
      await rooms.store.close();
      await stores.presence.close();
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
