import {
  advanceClock,
  type BossView,
  type BossWorldView,
  type BossZoneView,
  type GateCommand,
  type InventorySlot,
  availableRecipes,
  createCommandLedger,
  movePlayer,
  stationsInReach,
  STRUCTURE_INTERACT_RANGE,
  type IslandEnv,
  type IslandSim,
  type RecipeAvailability,
  type SimContext,
  type SimEvent,
  type SimPlayer,
  type Vec2,
  type WorldCommand,
} from '@ashen/game-core';
import type { RecipeId, SkillNodeId, StructureId } from '@ashen/game-data';
import {
  catalogueContent,
  islandEnvFor,
  parseServerMessage,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ContainerRef,
  type DeltaSnapshot,
  type IslandSnapshot,
  type JoinRequest,
  type PackSource,
  type PlayerCommand,
  type ServerMessage,
  type WorldEvent,
} from '@ashen/protocol';
import { generateIsland, type GeneratedIsland, type IslandPlan } from '@ashen/worldgen';
import { authApi } from '../lib/authApi';
import { clearReconnect, getReconnect, setReconnect } from '../lib/identity';
import { applyDeltaToMirror, applyEventToMirror, INTERPOLATION_DELAY_SECONDS, interpolate, mirrorFromSnapshot, pushSample, reconcilePosition, type EntityTrack } from './mirror';
import { checkpointToast } from './checkpoint';
import { newlyKnown } from './travel';
import { SAME_ID_RETRY, applySatchelUpdate, beginTransfer, initialSatchel, NO_SATCHEL, planPack, settleApplied, settleRejected, withSlots } from './satchel';
import type { ConnectionState, GameRuntime, PartyMember, SatchelOps } from './runtime';
import type { GameSession } from './session';
import { ALREADY_CONNECTED_TEXT, isTerminalReconnectError, JoinError, joinWithTicket, REPLACED_TEXT, SIGNED_OUT_CODE, SIGNED_OUT_REDIRECT } from './ticketJoin';

/**
 * Online session: one WebSocket to the authoritative room (ADR 0001). The
 * scene renders the local `island` mirror; the local player is predicted
 * with the shared `movePlayer` rule and reconciled to the server, remote
 * entities are interpolated ~100 ms behind, and every other outcome arrives
 * as an authoritative event or delta.
 */

/** What to join; `connect` adds a fresh signed ticket to each hello. */
export type JoinIntent = Omit<Extract<JoinRequest, { kind: 'world' }>, 'ticket'>;

export interface NetSessionOptions {
  url: string;
  join: JoinIntent;
  runtime: GameRuntime;
}

type Welcome = Extract<ServerMessage, { type: 'server:welcome' }>;

/** ASSUMPTION: movement is sent at most this often; the server keeps applying the last vector. */
const MOVE_SEND_INTERVAL_MS = 50;
const PING_INTERVAL_MS = 5000;
const RECONNECT_BASE_MS = 500;
const RECONNECT_MAX_MS = 8000;
const RECONNECT_TRIES = 10;
const PARTY_SYNC_INTERVAL_MS = 500;

const nowSeconds = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

const newCommandId = (): string => (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

/** How long "Leave world" waits for the server to close the socket before going on. */
const LEAVE_WAIT_MS = 1500;

export class NetSessionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'NetSessionError';
  }
}

/** Opens a socket, sends `client:hello` and resolves on `server:welcome`. The socket stays open; the caller takes over its handlers. */
function handshake(url: string, join: JoinRequest): Promise<{ ws: WebSocket; welcome: Welcome }> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('WebSocket unavailable'));
      return;
    }
    let settled = false;
    const fail = (error: Error): void => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // already closed
      }
      reject(error);
    };
    ws.onopen = () => {
      const hello: ClientMessage = { v: PROTOCOL_VERSION, type: 'client:hello', protocolVersion: PROTOCOL_VERSION, join };
      ws.send(JSON.stringify(hello));
    };
    ws.onerror = () => fail(new NetSessionError('SOCKET', 'Could not reach the server'));
    ws.onclose = (ev) => fail(new NetSessionError('CLOSED', ev.reason || 'The server closed the connection'));
    ws.onmessage = (ev) => {
      const msg = decode(ev.data);
      if (!msg) return;
      if (msg.type === 'server:error') {
        fail(new NetSessionError(msg.code, msg.message));
        return;
      }
      if (msg.type !== 'server:welcome') return;
      settled = true;
      ws.onopen = null;
      ws.onerror = null;
      ws.onclose = null;
      ws.onmessage = null;
      resolve({ ws, welcome: msg });
    };
  });
}

function decode(data: unknown): ServerMessage | null {
  let raw: unknown;
  try {
    raw = JSON.parse(typeof data === 'string' ? data : String(data));
  } catch {
    console.warn('[net] ignoring non-JSON message');
    return null;
  }
  const parsed = parseServerMessage(raw);
  if (!parsed.ok) {
    console.warn(`[net] ignoring invalid message: ${parsed.error}`);
    return null;
  }
  return parsed.value;
}

interface PendingCommand {
  command: PlayerCommand;
}

type SatchelBody = { type: 'satchel:pack'; payload: { source: PackSource; satchelSlot: number | null } } | { type: 'satchel:unpack'; payload: { satchelSlot: number } };

const isSatchelCommand = (command: PlayerCommand): boolean => command.type === 'satchel:pack' || command.type === 'satchel:unpack';

export class NetSession implements GameSession {
  readonly kind = 'online' as const;
  readonly playerId: string;
  /** Null for public worlds; the private code otherwise. */
  readonly joinCode: string | null;
  readonly worldId: string;
  islandId: string;
  island: IslandSim;
  generated: GeneratedIsland;
  env: IslandEnv;
  knownIslandIds: readonly string[];
  /** M13: every island of the world in order, from the welcome. */
  islandPlan: IslandPlan;
  /** M14: interpolated bosses, the island's lingering zones and the world-wide boss state. */
  bosses: readonly BossView[] = [];
  bossZones: readonly BossZoneView[] = [];
  bossWorld: BossWorldView | null = null;
  private rawBosses: readonly BossView[] = [];

  private ws: WebSocket | null;
  private reconnectToken: string;
  readonly seed: number;
  private readonly runtime: GameRuntime;
  private readonly url: string;
  private disposed = false;
  private replaced = false;
  private sequence = 0;
  private clientTick = 0;
  private readonly pending = new Map<number, PendingCommand>();
  /** Sent transfers by commandId (dropped once settled, except same-id retries) so a retry reuses the same key. */
  private readonly sentTransfers = new Map<string, { body: SatchelBody; view: { direction: 'pack' | 'unpack'; satchelSlot: number; stack: InventorySlot } }>();
  private readonly events: SimEvent[] = [];
  private readonly tracks = new Map<string, EntityTrack>();
  private authoritativeSelf: Vec2 | null = null;
  private lastSelf: SimPlayer;
  private readonly offline = new Set<string>();
  private desiredMove: { x: number; y: number; facing: string } | null = null;
  private lastMoveSent: { x: number; y: number; facing: string } | null = null;
  private lastMoveSentAt = 0;
  private moveDirty = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastPartySync = 0;
  private lastPartyKey = '';
  private readonly simCtx: SimContext;

  private constructor(opts: NetSessionOptions, ws: WebSocket, welcome: Welcome) {
    this.runtime = opts.runtime;
    this.url = opts.url;
    this.ws = ws;
    this.playerId = welcome.playerId;
    this.joinCode = welcome.joinCode ?? null;
    this.worldId = welcome.world.id;
    this.reconnectToken = welcome.reconnectToken;
    this.seed = welcome.world.seed;
    this.knownIslandIds = welcome.world.knownIslandIds;
    this.islandPlan = welcome.world.islandPlan;
    const built = this.buildIsland(welcome.snapshot);
    this.islandId = built.island.islandId;
    this.island = built.island;
    this.generated = built.generated;
    this.env = built.env;
    this.lastSelf = this.island.players[this.playerId] ?? missingSelf(this.playerId, this.islandId);
    this.takeBosses(welcome.snapshot);
    this.simCtx = {
      content: catalogueContent,
      random: Math.random,
      ledger: createCommandLedger(),
      isBlocked: (tx, ty) => this.env.isBlocked(tx, ty),
      isBuildable: (tx, ty) => this.env.isBuildable(tx, ty),
      isDock: (tx, ty) => this.env.isDock(tx, ty),
    };
    setReconnect(this.worldId, { token: this.reconnectToken, playerId: this.playerId });
    this.runtime.satchel.set(initialSatchel(welcome.satchel.slots));
    this.runtime.satchelOps = this.satchelOps();
    this.attach(ws);
    this.startHeartbeat();
    this.setConnection({ mode: 'online', status: 'connected', joinCode: this.joinCode, pingMs: null, pending: 0, message: null });
    this.syncParty(true);
  }

  static async connect(opts: NetSessionOptions): Promise<NetSession> {
    opts.runtime.connection.set((c) => ({ ...c, mode: 'online', status: 'connecting', message: null }));
    try {
      let joined: { ws: WebSocket; welcome: Welcome };
      try {
        joined = await joinWithTicket(
          () => authApi.ticket(),
          (ticket) => handshake(opts.url, { ...opts.join, ticket }),
        );
      } catch (err) {
        // this account already holds a slot in the room: resume it with the stored token before reporting an error
        const stored = err instanceof JoinError && err.code === 'ALREADY_CONNECTED' ? getReconnect(opts.join.worldId) : null;
        if (!stored) throw err;
        try {
          joined = await joinWithTicket(
            () => authApi.ticket(),
            (ticket) => handshake(opts.url, { kind: 'reconnect', token: stored.token, ticket }),
          );
        } catch {
          throw err;
        }
      }
      return new NetSession(opts, joined.ws, joined.welcome);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection failed';
      opts.runtime.connection.set((c) => ({ ...c, mode: 'online', status: 'lost', message }));
      throw err;
    }
  }

  /** The last island is the final one once the world has three or more; a legacy two-island world has none. */
  get finalIslandId(): string | null {
    return this.islandPlan.length >= 3 ? (this.islandPlan[this.islandPlan.length - 1]?.islandId ?? null) : null;
  }

  get player(): SimPlayer {
    const p = this.island.players[this.playerId];
    if (p) this.lastSelf = p;
    return p ?? this.lastSelf;
  }

  // ---- GameSession -------------------------------------------------------

  move(move: Vec2, dt: number): void {
    const before = this.island.players[this.playerId];
    if (!before) return;
    this.island = movePlayer(this.island, this.playerId, move, dt, this.simCtx);
    const after = this.island.players[this.playerId] ?? before;
    const desired = { x: move.x, y: move.y, facing: after.facing };
    const last = this.lastMoveSent;
    const changed = !last || last.x !== desired.x || last.y !== desired.y || last.facing !== desired.facing;
    const moving = desired.x !== 0 || desired.y !== 0;
    this.desiredMove = desired;
    if (changed || moving) this.moveDirty = true;
    this.flushMove(desired);
  }

  step(dt: number): SimEvent[] {
    this.clientTick += 1;
    const island = this.island;
    const now = nowSeconds();
    const renderTime = now - INTERPOLATION_DELAY_SECONDS;
    const players = { ...island.players };
    const enemies = { ...island.enemies };
    for (const [id, track] of this.tracks) {
      const p = players[id];
      if (p && id !== this.playerId) {
        players[id] = { ...p, position: interpolate(track, renderTime) };
        continue;
      }
      const e = enemies[id];
      if (e) enemies[id] = { ...e, position: interpolate(track, renderTime) };
      else if (!p && !this.rawBosses.some((b) => b.id === id)) this.tracks.delete(id);
    }
    this.bosses = this.rawBosses.map((b) => {
      const track = this.tracks.get(b.id);
      return track ? { ...b, position: interpolate(track, renderTime) } : b;
    });
    const self = players[this.playerId];
    if (self && this.authoritativeSelf) {
      const corrected = reconcilePosition(self.position, this.authoritativeSelf);
      if (corrected !== self.position) players[this.playerId] = { ...self, position: corrected };
    }
    this.island = { ...island, worldSeconds: island.worldSeconds + dt, clock: advanceClock(island.clock, dt), players, enemies };
    if (this.moveDirty && this.desiredMove) this.flushMove(this.desiredMove);
    if (Date.now() - this.lastPartySync > PARTY_SYNC_INTERVAL_MS) this.syncParty(false);
    return this.events.splice(0, this.events.length);
  }

  apply(command: WorldCommand | GateCommand): { accepted: boolean; reason: string | null; events: SimEvent[] } {
    const mapped = toPlayerCommand(command, newCommandId(), this.nextSequence());
    this.pending.set(mapped.sequence, { command: mapped });
    this.send({ v: PROTOCOL_VERSION, type: 'client:command', command: mapped });
    this.setConnection((c) => ({ ...c, pending: this.pending.size }));
    return { accepted: true, reason: null, events: [] };
  }

  stations(): Set<string> {
    return stationsInReach(this.island, catalogueContent, this.player.position, STRUCTURE_INTERACT_RANGE);
  }

  recipes(): RecipeAvailability[] {
    return availableRecipes(catalogueContent, this.player, this.stations());
  }

  save(): Promise<void> {
    return Promise.resolve();
  }

  dispose(): void {
    this.runtime.takeOver = null;
    this.clearSatchel();
    this.replaced = false;
    if (this.disposed) return;
    this.disposed = true;
    this.stopHeartbeat();
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:leave' } satisfies ClientMessage));
        } catch {
          // closing anyway
        }
      }
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
      ws.close();
    }
    this.setConnection((c) => ({ ...c, status: 'offline', pingMs: null }));
  }

  /**
   * Leave the world on purpose (menu "Leave world"): tell the server, wait briefly for it to close the
   * socket so the seat is free before the directory loads, then stop. Never reconnects afterwards.
   */
  async leave(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.runtime.takeOver = null;
    this.replaced = false;
    this.clearSatchel();
    this.stopHeartbeat();
    const ws = this.ws;
    this.ws = null;
    clearReconnect(this.worldId);
    if (ws && ws.readyState === WebSocket.OPEN) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, LEAVE_WAIT_MS);
        const done = (): void => {
          clearTimeout(timer);
          resolve();
        };
        ws.onclose = done;
        ws.onerror = done;
        ws.onmessage = null;
        try {
          ws.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'client:leave' } satisfies ClientMessage));
        } catch {
          done();
        }
      });
    }
    ws?.close();
    this.setConnection((c) => ({ ...c, status: 'offline', pingMs: null }));
  }

  // ---- satchel -----------------------------------------------------------

  private satchelOps(): SatchelOps {
    return {
      pack: (source, stack, satchelSlot) => {
        const plan = planPack(this.runtime.satchel.get(), satchelSlot);
        // no free slot: the UI already disables Pack; the server would answer SATCHEL_FULL
        if (!plan) return;
        this.sendTransfer(newCommandId(), { type: 'satchel:pack', payload: { source, satchelSlot: plan.payloadSlot } }, { direction: 'pack', satchelSlot: plan.displaySlot, stack });
      },
      unpack: (satchelSlot) => {
        const stack = this.runtime.satchel.get().slots[satchelSlot];
        if (!stack) return;
        this.sendTransfer(newCommandId(), { type: 'satchel:unpack', payload: { satchelSlot } }, { direction: 'unpack', satchelSlot, stack });
      },
      retry: (commandId) => {
        const failed = this.sentTransfers.get(commandId);
        if (!failed) return;
        // the identical payload goes out again under the same key; only the slot drawn while waiting is refreshed
        const plan = failed.body.type === 'satchel:pack' && failed.body.payload.satchelSlot === null ? planPack(this.runtime.satchel.get(), null) : null;
        this.sendTransfer(commandId, failed.body, plan ? { ...failed.view, satchelSlot: plan.displaySlot } : failed.view);
      },
    };
  }

  /** A transfer is one user action: `commandId` is its idempotency key, reused only for a retry of the same action. */
  private sendTransfer(commandId: string, body: SatchelBody, view: { direction: 'pack' | 'unpack'; satchelSlot: number; stack: InventorySlot }): void {
    const command = { commandId, sequence: this.nextSequence(), ...body } as PlayerCommand;
    this.sentTransfers.set(commandId, { body, view });
    this.pending.set(command.sequence, { command });
    this.runtime.satchel.set((st) => beginTransfer(st, { commandId, ...view }));
    this.send({ v: PROTOCOL_VERSION, type: 'client:command', command });
    this.setConnection((c) => ({ ...c, pending: this.pending.size }));
  }

  private clearSatchel(): void {
    this.runtime.satchelOps = null;
    this.runtime.satchel.set(NO_SATCHEL);
  }

  // ---- wire --------------------------------------------------------------

  private attach(ws: WebSocket): void {
    ws.onmessage = (ev) => {
      const msg = decode(ev.data);
      if (msg) this.handle(msg);
    };
    ws.onclose = () => this.onDropped('Connection closed');
    ws.onerror = () => this.onDropped('Connection error');
  }

  private send(message: ClientMessage): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  private nextSequence(): number {
    this.sequence += 1;
    return this.sequence;
  }

  private flushMove(desired: { x: number; y: number; facing: string }): void {
    if (!this.moveDirty) return;
    const now = Date.now();
    if (now - this.lastMoveSentAt < MOVE_SEND_INTERVAL_MS) return;
    const facing = this.island.players[this.playerId]?.facing ?? 's';
    const sent = this.send({ v: PROTOCOL_VERSION, type: 'client:command', command: { commandId: newCommandId(), sequence: this.nextSequence(), type: 'player:move', payload: { move: { x: desired.x, y: desired.y }, facing, clientTick: this.clientTick } } });
    this.lastMoveSentAt = now;
    this.lastMoveSent = { x: desired.x, y: desired.y, facing };
    // keep re-sending while moving (20 Hz); once more after returning to zero, then stop
    this.moveDirty = sent && (desired.x !== 0 || desired.y !== 0);
  }

  private handle(msg: ServerMessage): void {
    switch (msg.type) {
      case 'server:delta':
        this.onDelta(msg.delta);
        return;
      case 'server:event':
        if (msg.event.type === 'island:snapshot') {
          this.onIslandSnapshot(msg.event.snapshot);
          return;
        }
        if (msg.islandId !== this.islandId) return;
        this.onEvent(msg.event);
        return;
      case 'server:ack': {
        const pending = this.pending.get(msg.sequence);
        this.pending.delete(msg.sequence);
        if (pending && isSatchelCommand(pending.command)) {
          // satchel transfers report inline in the satchel UI, not as a toast
          const commandId = pending.command.commandId;
          if (msg.result.status === 'applied' || !SAME_ID_RETRY.has(msg.result.reason)) this.sentTransfers.delete(commandId);
          this.runtime.satchel.set((st) => (msg.result.status === 'applied' ? settleApplied(st, commandId) : settleRejected(st, commandId, msg.result.reason)));
        } else if (pending && msg.result.status === 'rejected') {
          this.events.push({ type: 'command:rejected', playerId: this.playerId, commandId: pending.command.commandId, reason: msg.result.reason });
        }
        this.setConnection((c) => (c.pending === this.pending.size ? c : { ...c, pending: this.pending.size }));
        return;
      }
      case 'server:satchel':
        this.runtime.satchel.set((st) => applySatchelUpdate(st, msg.update));
        return;
      case 'server:snapshot':
        this.onIslandSnapshot(msg.snapshot);
        return;
      case 'server:pong':
        this.setConnection((c) => ({ ...c, pingMs: Math.max(0, Date.now() - msg.sentAt) }));
        return;
      case 'server:error':
        if (msg.fatal) {
          const replaced = msg.code === 'SESSION_REPLACED';
          const text = replaced ? REPLACED_TEXT : msg.message;
          this.runtime.toast(text, 'warn');
          this.disposed = true;
          this.replaced = replaced;
          this.runtime.takeOver = replaced ? () => void this.takeOver() : null;
          this.stopHeartbeat();
          this.ws?.close();
          this.ws = null;
          this.setConnection((c) => ({ ...c, status: 'lost', message: text, canTakeOver: replaced }));
        } else {
          console.warn(`[net] server error ${msg.code}: ${msg.message}`);
        }
        return;
      case 'server:welcome':
        // only expected during a handshake; a stray one is ignored
        return;
      default:
        return;
    }
  }

  private onDelta(delta: DeltaSnapshot): void {
    const t = nowSeconds();
    for (const p of delta.players) if (p.id !== this.playerId) this.tracks.set(p.id, pushSample(this.tracks.get(p.id), { t, position: p.position }));
    for (const e of delta.enemies) this.tracks.set(e.id, pushSample(this.tracks.get(e.id), { t, position: e.position }));
    if (delta.bosses) {
      // the full list every delta: a boss absent from it is gone
      for (const b of delta.bosses) this.tracks.set(b.id, pushSample(this.tracks.get(b.id), { t, position: b.position }));
      const live = new Set(delta.bosses.map((b) => b.id));
      for (const old of this.rawBosses) if (!live.has(old.id)) this.tracks.delete(old.id);
      this.rawBosses = delta.bosses;
      this.bosses = delta.bosses;
    }
    if (delta.bossZones) this.bossZones = delta.bossZones;
    for (const id of delta.removedEntityIds) this.tracks.delete(id);
    this.authoritativeSelf = { x: delta.self.position.x, y: delta.self.position.y };
    const hadSelf = this.playerId in this.island.players;
    this.island = applyDeltaToMirror(this.island, delta, this.playerId);
    if (!hadSelf) this.authoritativeSelf = null;
  }

  private onEvent(event: WorldEvent): void {
    if (event.type === 'player:checkpoint_set') {
      // session event for this player only; the next delta carries the checkpoint itself
      if (event.playerId === this.playerId) {
        const self = this.island.players[this.playerId];
        if (self) this.island = { ...this.island, players: { ...this.island.players, [this.playerId]: { ...self, checkpoint: event.checkpoint } } };
        this.runtime.toast(checkpointToast(event.checkpoint, event.source), 'info');
      }
      return;
    }
    this.island = applyEventToMirror(this.island, event, this.playerId);
    switch (event.type) {
      case 'player:joined':
        this.offline.delete(event.player.id);
        if (event.player.id !== this.playerId) this.runtime.toast(`${event.player.displayName} joined the expedition`, 'info');
        this.syncParty(true);
        return;
      case 'player:left':
        this.runtime.toast(`${this.nameOf(event.playerId)} left the expedition`, 'info');
        this.offline.delete(event.playerId);
        this.tracks.delete(event.playerId);
        this.syncParty(true);
        return;
      case 'player:disconnected':
        if (event.playerId !== this.playerId) {
          this.offline.add(event.playerId);
          this.runtime.toast(`${this.nameOf(event.playerId)} lost connection`, 'warn');
        }
        this.syncParty(true);
        return;
      case 'player:reconnected':
        if (event.playerId !== this.playerId) {
          this.offline.delete(event.playerId);
          this.runtime.toast(`${this.nameOf(event.playerId)} is back`, 'info');
        }
        this.syncParty(true);
        return;
      case 'map:discovered':
      case 'world:saved':
      case 'island:snapshot':
        return;
      case 'world:known_islands': {
        // the final dock unlocked: update the sailable list live and tell the party; the travel panel reads `knownIslandIds` each frame
        const added = newlyKnown(this.knownIslandIds, event.knownIslandIds);
        this.knownIslandIds = event.knownIslandIds;
        if (added.length > 0) this.runtime.toast('A new island has been charted.', 'info');
        return;
      }
      case 'world:bosses':
        this.bossWorld = event.bosses;
        return;
      case 'relic:delivered': {
        // the socket fills at once; the world:bosses that follows is the authority
        const gate = this.bossWorld?.gate;
        if (this.bossWorld && gate) this.bossWorld = { ...this.bossWorld, gate: { ...gate, deliveredRelicIds: event.deliveredRelicIds } };
        this.events.push(event);
        return;
      }
      case 'gate:opened': {
        const gate = this.bossWorld?.gate;
        if (this.bossWorld && gate) this.bossWorld = { ...this.bossWorld, gate: { ...gate, open: true } };
        this.events.push(event);
        return;
      }
      case 'player:pulled':
        // a pull is a snap, not a slide: take the server's position as both the predicted and the authoritative one
        if (event.playerId === this.playerId) {
          const self = this.island.players[this.playerId];
          if (self) this.island = { ...this.island, players: { ...this.island.players, [this.playerId]: { ...self, position: { ...event.position } } } };
          this.authoritativeSelf = { ...event.position };
        }
        this.events.push(event);
        return;
      case 'island:transition':
        for (const id of event.playerIds) if (id !== this.playerId) this.tracks.delete(id);
        this.events.push(event);
        this.syncParty(true);
        return;
      default:
        this.events.push(event);
    }
  }

  private onIslandSnapshot(snapshot: IslandSnapshot): void {
    const built = this.buildIsland(snapshot);
    this.tracks.clear();
    this.authoritativeSelf = null;
    this.island = built.island;
    this.generated = built.generated;
    this.env = built.env;
    this.islandId = built.island.islandId;
    this.takeBosses(snapshot);
    this.syncParty(true);
  }

  /** Bosses, zones and the world-wide boss state from a full snapshot (join, reconnect, island change). */
  private takeBosses(snapshot: IslandSnapshot): void {
    this.rawBosses = snapshot.bosses ?? [];
    this.bosses = this.rawBosses;
    this.bossZones = snapshot.bossZones ?? [];
    if (snapshot.bossWorld) this.bossWorld = snapshot.bossWorld;
  }

  private buildIsland(snapshot: IslandSnapshot): { island: IslandSim; generated: GeneratedIsland; env: IslandEnv } {
    const islandId = snapshot.island.islandId;
    if (this.generated && this.generated.metadata.islandId === islandId && this.generated.metadata.templateId === snapshot.island.templateId) {
      return { island: mirrorFromSnapshot(snapshot), generated: this.generated, env: this.env };
    }
    // regenerate exactly as the server did: at the island's own generator version and with the final-island flag, so collision and nodes match
    const result = generateIsland({
      worldSeed: this.seed,
      islandId,
      templateId: snapshot.island.templateId,
      generatorVersion: snapshot.island.generatorVersion,
      ...(snapshot.island.isFinal === undefined ? {} : { isFinal: snapshot.island.isFinal }),
    });
    if (!result.ok) throw new NetSessionError('WORLDGEN', `Could not generate ${islandId}: ${result.error}`);
    // the server's metadata is the authority for what the scene draws (placed hazards, POIs); terrain and nodes come from the regeneration
    const generated: GeneratedIsland = { ...result.island, metadata: snapshot.island };
    return { island: mirrorFromSnapshot(snapshot), generated, env: islandEnvFor(generated) };
  }

  // ---- reconnect ---------------------------------------------------------

  private onDropped(reason: string): void {
    if (this.disposed) return;
    const ws = this.ws;
    if (ws) {
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
    }
    this.ws = null;
    this.stopHeartbeat();
    this.setConnection((c) => ({ ...c, status: 'reconnecting', pingMs: null, message: reason }));
    void this.reconnectLoop();
  }

  private async reconnectLoop(): Promise<void> {
    for (let attempt = 0; attempt < RECONNECT_TRIES && !this.disposed; attempt += 1) {
      const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** attempt);
      this.setConnection((c) => ({ ...c, status: 'reconnecting', message: `Reconnecting (try ${attempt + 1} of ${RECONNECT_TRIES})…` }));
      await new Promise((r) => setTimeout(r, delay));
      if (this.disposed) return;
      try {
        const { ws, welcome } = await this.reconnectHello();
        if (this.disposed) {
          ws.close();
          return;
        }
        this.resume(ws, welcome);
        return;
      } catch (err) {
        if (this.stopFor(err)) return;
      }
    }
    if (!this.disposed) this.giveUp('Connection lost. The server could not be reached.');
  }

  private resume(ws: WebSocket, welcome: Welcome): void {
    this.ws = ws;
    this.reconnectToken = welcome.reconnectToken;
    this.knownIslandIds = welcome.world.knownIslandIds;
    this.islandPlan = welcome.world.islandPlan;
    setReconnect(this.worldId, { token: this.reconnectToken, playerId: this.playerId });
    this.onIslandSnapshot(welcome.snapshot);
    this.runtime.satchel.set((st) => withSlots(st, welcome.satchel.slots));
    this.runtime.satchelOps = this.satchelOps();
    this.attach(ws);
    this.startHeartbeat();
    this.lastMoveSent = null;
    this.moveDirty = this.desiredMove !== null;
    // replay unacknowledged commands in order with their original ids; the server dedupes by commandId
    const replay = [...this.pending.values()].sort((a, b) => a.command.sequence - b.command.sequence);
    for (const p of replay) this.send({ v: PROTOCOL_VERSION, type: 'client:command', command: p.command });
    this.setConnection({ mode: 'online', status: 'connected', joinCode: this.joinCode, pingMs: null, pending: this.pending.size, message: null });
    this.runtime.toast('Reconnected', 'info');
  }

  /** A reconnect hello always carries a fresh ticket (the server checks it owns the slot). */
  private reconnectHello(): Promise<{ ws: WebSocket; welcome: Welcome }> {
    return joinWithTicket(
      () => authApi.ticket(),
      (ticket) => handshake(this.url, { kind: 'reconnect', token: this.reconnectToken, ticket }),
    );
  }

  /** Ends reconnecting for good when the error is terminal; returns whether it did. */
  private stopFor(err: unknown): boolean {
    const code = err instanceof NetSessionError || err instanceof JoinError ? err.code : '';
    if (!isTerminalReconnectError(code)) return false;
    if (code === SIGNED_OUT_CODE) {
      this.giveUp(err instanceof Error ? err.message : 'Your sign-in has ended.');
      if (typeof window !== 'undefined') window.location.assign(SIGNED_OUT_REDIRECT);
      return true;
    }
    if (code === 'ALREADY_CONNECTED') this.giveUp(ALREADY_CONNECTED_TEXT);
    else if (code === 'UNAUTHENTICATED') this.giveUp('Your sign-in has ended. Sign in again to continue.');
    else this.giveUp(err instanceof Error ? err.message : 'Connection lost.');
    return true;
  }

  /** "Play here instead": one deliberate reconnect after another tab took the slot. No retry loop. */
  private async takeOver(): Promise<void> {
    if (!this.replaced) return;
    this.replaced = false;
    this.runtime.takeOver = null;
    this.disposed = false;
    this.setConnection((c) => ({ ...c, status: 'reconnecting', canTakeOver: false, message: 'Taking this world back…' }));
    try {
      const { ws, welcome } = await this.reconnectHello();
      if (this.disposed) {
        ws.close();
        return;
      }
      this.resume(ws, welcome);
    } catch (err) {
      if (!this.stopFor(err)) this.giveUp('Could not take the world back. Go back to the menu and join again.');
    }
  }

  private giveUp(message: string): void {
    this.disposed = true;
    this.stopHeartbeat();
    this.setConnection((c) => ({ ...c, status: 'lost', pingMs: null, message }));
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = setInterval(() => this.send({ v: PROTOCOL_VERSION, type: 'client:ping', sentAt: Date.now() }), PING_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  // ---- runtime bridge ----------------------------------------------------

  private setConnection(next: ConnectionState | ((c: ConnectionState) => ConnectionState)): void {
    this.runtime.connection.set(next);
  }

  private nameOf(playerId: string): string {
    return this.island.players[playerId]?.displayName ?? this.runtime.hud.get().party.find((m) => m.playerId === playerId)?.displayName ?? 'A companion';
  }

  private syncParty(force: boolean): void {
    this.lastPartySync = Date.now();
    const members: PartyMember[] = Object.values(this.island.players)
      .filter((p) => p.id !== this.playerId)
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .map((p) => ({ playerId: p.id, displayName: p.displayName, characterId: p.characterId, lifeState: p.lifeState, health: Math.round(p.vitals.health), online: !this.offline.has(p.id) }));
    const key = members.map((m) => `${m.playerId}|${m.displayName}|${m.characterId}|${m.lifeState}|${m.health}|${m.online ? 1 : 0}`).join(';');
    if (!force && key === this.lastPartyKey) return;
    this.lastPartyKey = key;
    this.runtime.hud.set((h) => ({ ...h, party: members }));
  }
}

function missingSelf(playerId: string, islandId: string): SimPlayer {
  return {
    id: playerId,
    userId: '',
    characterId: 'rowan',
    displayName: '',
    islandId,
    position: { x: 0, y: 0 },
    facing: 's',
    vitals: { health: 100, hunger: 100, stamina: 100 },
    lifeState: 'alive',
    inventory: { slots: [], hotbar: [] },
    equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [],
    unlockedSkillIds: [],
    skillPoints: 0,
    respawnPoint: { islandId, position: { x: 0, y: 0 } },
    checkpoint: { islandId, kind: 'spawn', entityId: null },
    deathCacheIds: [],
    milestoneIds: [],
    discoveredItemIds: [],
    discoveredPoiIds: [],
    attackReadyAt: 0,
    dodgeUntil: 0,
    invulnerableUntil: 0,
    abilityReadyAt: 0,
    quickHarvestUntil: 0,
    gather: null,
    respawnAt: null,
    starvingSeconds: 0,
    lastDamagedAt: 0,
  };
}

function storageRef(structureEntityId: string, ref: { kind: 'inventory' | 'storage'; slot: number }): ContainerRef {
  return ref.kind === 'storage' ? { kind: 'structure', entityId: structureEntityId, slot: ref.slot } : { kind: 'inventory', slot: ref.slot };
}

/** Maps a sim-level WorldCommand to the wire PlayerCommand. Ids are validated by the server, so the casts only satisfy the catalogue enums. */
export function toPlayerCommand(command: WorldCommand | GateCommand, commandId: string, sequence: number): PlayerCommand {
  const base = { commandId, sequence };
  switch (command.type) {
    case 'player:interact':
      return { ...base, type: 'player:interact', payload: { targetEntityId: command.targetEntityId } };
    case 'player:cancel_gather':
      return { ...base, type: 'player:cancel_gather', payload: {} };
    case 'player:attack':
      return { ...base, type: 'player:attack', payload: { facing: command.facing } };
    case 'player:dodge':
      return { ...base, type: 'player:dodge', payload: { direction: command.direction } };
    case 'player:use_ability':
      return { ...base, type: 'player:use_ability', payload: {} };
    case 'player:use_item':
      return { ...base, type: 'player:use_item', payload: { hotbarSlot: command.hotbarSlot } };
    case 'inventory:move_item':
      return { ...base, type: 'inventory:move_item', payload: { from: command.from, to: command.to, quantity: command.quantity } };
    case 'storage:move_item':
      return { ...base, type: 'inventory:move_item', payload: { from: storageRef(command.structureEntityId, command.from), to: storageRef(command.structureEntityId, command.to), quantity: null } };
    case 'craft:request':
      return { ...base, type: 'craft:request', payload: { recipeId: command.recipeId as RecipeId, stationEntityId: null } };
    case 'structure:place':
      return { ...base, type: 'structure:place', payload: { structureId: command.structureId as StructureId, tile: command.tile, rotation: command.rotation } };
    case 'player:respawn':
      return { ...base, type: 'player:respawn', payload: {} };
    case 'skill:unlock':
      return { ...base, type: 'skill:unlock', payload: { skillNodeId: command.skillNodeId as SkillNodeId } };
    case 'island:travel':
      return { ...base, type: 'island:travel', payload: { dockEntityId: command.dockEntityId, destinationIslandId: command.destinationIslandId } };
    case 'checkpoint:activate':
      return { ...base, type: 'checkpoint:activate', payload: { entityId: command.entityId } };
    case 'gate:deliver':
      return { ...base, type: 'gate:deliver', payload: { gateEntityId: command.gateEntityId, hotbarSlot: command.hotbarSlot } };
  }
}
