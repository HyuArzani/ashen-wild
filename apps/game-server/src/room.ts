import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  SIMULATION,
  TICK_SECONDS,
  addItems,
  arrivalPoint,
  emptySatchelSlots,
  isNearCheckpointSite,
  packBlockReason,
  stackAt,
  withWholeStack,
  withoutStack,
  normalizeMove,
  tileCenter,
  type Facing,
  type IslandSim,
  type ItemStack,
  type SatchelStack,
  type SimEvent,
  type SimPlayer,
  type StorageRef,
  type StructureState,
  type Vec2,
  type GateCommand,
  type WorldCommand,
} from '@ashen/game-core';
import { CATALOGUE_VERSION, type IslandTemplateId } from '@ashen/game-data';
import {
  CommandRejectReasonSchema,
  SAVE_SCHEMA_VERSION,
  TRANSFER_KEYS_KEPT,
  WorldHost,
  toBossView,
  toBossZoneView,
  toPlayerSave,
  type CommandRejectReason,
  type ContainerRef,
  type DeltaSnapshot,
  type IslandSnapshot,
  type PlayerCommand,
  type Satchel,
  type WorldEvent,
  type WorldRef,
  type WorldSave,
} from '@ashen/protocol';
import { GENERATOR_VERSION, createMapDiscovery } from '@ashen/worldgen';
import type { SatchelStore, TransferRecord } from '@ashen/accounts';
import type { ClientConnection } from './connection';
import type { TransferCoordinator } from './transfers';
import type { WorldSaveStore } from './store';

/**
 * One hosted world and the clients attached to it (04 §4 room lifecycle).
 * The room never re-implements rules: it feeds movement input to the
 * WorldHost, applies validated commands through it, and relays the
 * resulting events, deltas and snapshots to the right connections.
 */

export interface Slot {
  playerId: string;
  userId: string;
  displayName: string;
  characterId: string;
  reconnectToken: string;
  connection: ClientConnection | null;
  /** Highest acknowledged command sequence for the current connection session. */
  lastSequence: number;
  disconnectedAt: number | null;
  moveInput: { move: Vec2; facing: Facing } | null;
  lastSeenIslandId: string;
  pendingDisconnectTimer: NodeJS.Timeout | null;
  /** SimPlayer removed from the simulation (grace expired, quit, or loaded from disk) and waiting for the same userId. */
  parked: SimPlayer | null;
  rate: { windowStart: number; count: number };
  /** M12: satchel keys applied to this player, newest last (saved with the player; capped at TRANSFER_KEYS_KEPT). */
  transferKeys: string[];
  /** Transfers queued or running for this slot; commands and `client:leave` wait on `transferChain`. */
  transferBusy: number;
  transferChain: Promise<void>;
}

export interface RoomPolicy {
  reconnectGraceSeconds: number;
  emptyRoomUnloadSeconds: number;
  saveIntervalSeconds: number;
  /** One JSON line per save and per load (M11-09 diagnostics). Defaults to console.log in the server; tests pass a no-op. */
  log?: (line: string) => void;
  /** Test hook (crash injection): awaited at each transfer step, after it is durable or applied as the name says. */
  onTransferStep?: (step: TransferStep, record: TransferRecord) => void | Promise<void>;
  /** M13: hide the final island's dock until `Room.unlockFinalIsland()`. Defaults to game-core FINAL_DOCK_GATE_ENABLED (off until M14); tests turn it on. */
  finalDockGate?: boolean;
}

export type TransferStep = 'begun' | 'mutated' | 'saved' | 'committed';

export interface RoomOptions {
  /** Directory world id (04 §14); the save is keyed by it. */
  worldId: string;
  name: string;
  /** 6-character join code; null for public worlds. */
  code: string | null;
  seed: number;
  /** Concurrent-player cap from the directory row (1-4). */
  maxPlayers: number;
  /** Island template the world starts on. */
  templateId: IslandTemplateId;
  store: WorldSaveStore;
  /** Satchel transfers: the account store, in-flight bookkeeping and crash recovery. */
  transfers: TransferCoordinator;
  /** After a commit: lets the manager refresh the same account's other connections. */
  publishSatchel?: (userId: string, satchel: Satchel, from: Room) => void;
  /** The persisted world, already loaded by the manager (null = generate from the seed). */
  loaded: WorldSave | null;
  /** The world owner's user id. */
  hostUserId: string;
  policy: RoomPolicy;
  /** A player was welcomed, disconnected or left: the manager publishes presence and stamps their last-played time right away (M10-02). */
  onActivity: (room: Room, userId: string) => void;
  /** Called when the room stops itself (empty-room unload); `closed` settles once the final save is written. */
  onUnload: (room: Room, closed: Promise<void>) => void;
}

export interface JoinInput {
  userId: string;
  displayName: string;
  characterId: string;
  /** The account satchel read by the server just before joining (welcome). Defaults to empty for direct unit-test joins. */
  satchel?: Satchel;
}

export type JoinResult = { ok: true; slot: Slot; kind: 'joined' | 'reconnected' } | { ok: false; code: 'WORLD_FULL' };

export const MAX_COMMANDS_PER_SECOND = 60;

const TICKS_PER_DELTA = Math.max(1, Math.round(SIMULATION.serverTickHz / SIMULATION.snapshotHz));

function playerSerial(worldId: string, playerId: string): number {
  const prefix = `${worldId}:p`;
  const n = playerId.startsWith(prefix) ? Number(playerId.slice(prefix.length)) : NaN;
  return Number.isInteger(n) ? n : 0;
}

export function toWorldCommand(c: PlayerCommand): WorldCommand | GateCommand | null {
  switch (c.type) {
    case 'player:move':
      return null;
    case 'player:interact':
      return { type: 'player:interact', targetEntityId: c.payload.targetEntityId };
    case 'player:attack':
      return { type: 'player:attack', facing: c.payload.facing };
    case 'player:dodge':
      return { type: 'player:dodge', direction: c.payload.direction };
    case 'player:use_ability':
      return { type: 'player:use_ability' };
    case 'player:use_item':
      return { type: 'player:use_item', hotbarSlot: c.payload.hotbarSlot };
    case 'inventory:move_item': {
      const { from, to, quantity } = c.payload;
      if (from.kind === 'structure' || to.kind === 'structure') {
        const structureEntityId = from.kind === 'structure' ? from.entityId : to.kind === 'structure' ? to.entityId : '';
        const ref = (r: ContainerRef): StorageRef | null => (r.kind === 'structure' ? { kind: 'storage', slot: r.slot } : r.kind === 'inventory' ? { kind: 'inventory', slot: r.slot } : null);
        const f = ref(from);
        const t = ref(to);
        return f && t ? { type: 'storage:move_item', structureEntityId, from: f, to: t } : null;
      }
      // ASSUMPTION: equipment slots are not movable through the sim yet; reject rather than guess.
      if (from.kind === 'equipment' || to.kind === 'equipment') return null;
      return { type: 'inventory:move_item', from, to, quantity };
    }
    case 'craft:request':
      return { type: 'craft:request', recipeId: c.payload.recipeId };
    case 'structure:place':
      return { type: 'structure:place', structureId: c.payload.structureId, tile: c.payload.tile, rotation: c.payload.rotation };
    case 'island:travel':
      return { type: 'island:travel', dockEntityId: c.payload.dockEntityId, destinationIslandId: c.payload.destinationIslandId };
    case 'player:respawn':
      return { type: 'player:respawn' };
    case 'checkpoint:activate':
      return { type: 'checkpoint:activate', entityId: c.payload.entityId };
    case 'satchel:pack':
    case 'satchel:unpack':
      return null; // M12 contract phase: not a sim command; the room's transfer path (build phase) handles these before this point
    case 'player:cancel_gather':
      return { type: 'player:cancel_gather' };
    case 'skill:unlock':
      return { type: 'skill:unlock', skillNodeId: c.payload.skillNodeId };
    case 'gate:deliver':
      // M14: socket a relic into the Final Gate (game-core validates range, slot and relic)
      return { type: 'gate:deliver', gateEntityId: c.payload.gateEntityId, hotbarSlot: c.payload.hotbarSlot };
  }
}

/** M14: events every connection receives, whatever island it is on (sim-schemas marks them WORLD-WIDE). */
export const WORLD_WIDE_EVENTS: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>(['boss:defeated', 'boss:announced', 'boss:departed', 'relic:delivered', 'gate:opened', 'world:bosses']);

export function toRejectReason(reason: string | null): CommandRejectReason {
  const parsed = CommandRejectReasonSchema.safeParse(reason);
  return parsed.success ? parsed.data : 'INVALID_TARGET';
}

export class Room {
  readonly code: string | null;
  readonly worldId: string;
  readonly name: string;
  readonly maxPlayers: number;
  readonly seed: number;
  readonly templateId: IslandTemplateId;
  readonly host: WorldHost;
  readonly slots = new Map<string, Slot>();
  tick = 0;

  private readonly store: WorldSaveStore;
  private readonly transfers: TransferCoordinator;
  private readonly satchels: SatchelStore;
  private readonly publishSatchel: ((userId: string, satchel: Satchel, from: Room) => void) | undefined;
  private readonly inflightTransfers = new Set<Promise<void>>();
  private readonly policy: RoomPolicy;
  private readonly onActivity: (room: Room, userId: string) => void;
  private readonly onUnload: (room: Room, closed: Promise<void>) => void;
  /** Serialises store writes so an older save can never land after a newer one. */
  private writes: Promise<void> = Promise.resolve();
  private readonly hostUserId: string;
  private readonly createdAt: number;
  private lastSave: WorldSave | null;
  private nextPlayerSerial = 1;
  private tickTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private emptyTimer: NodeJS.Timeout | null = null;
  private stopped = false;
  /** Per-island ids reported in `removedEntityIds` since the last delta. */
  private readonly tracked = new Map<string, { dead: Set<string>; alive: Set<string>; caches: Set<string> }>();

  constructor(opts: RoomOptions) {
    this.code = opts.code;
    this.seed = opts.seed;
    this.templateId = opts.templateId;
    this.worldId = opts.worldId;
    this.name = opts.name;
    this.maxPlayers = opts.maxPlayers;
    this.store = opts.store;
    this.transfers = opts.transfers;
    this.satchels = opts.transfers.satchels;
    this.publishSatchel = opts.publishSatchel;
    this.policy = opts.policy;
    this.onUnload = opts.onUnload;
    this.onActivity = opts.onActivity;
    const loaded = opts.loaded;
    this.lastSave = loaded;
    this.logLine('room:load', { save: loaded !== null, schemaVersion: loaded?.schemaVersion ?? null, updatedAt: loaded?.world.updatedAt ?? null, players: Room.playerSummary(loaded?.players ?? []) });
    this.hostUserId = loaded?.world.hostUserId ?? opts.hostUserId;
    this.createdAt = loaded?.world.createdAt ?? Date.now();
    this.host = new WorldHost({ seed: opts.seed, startTemplateId: opts.templateId, save: loaded, ...(opts.policy.finalDockGate === undefined ? {} : { finalDockGate: opts.policy.finalDockGate }) });
    // saved players wait parked until their userId joins; nobody idles in the sim
    for (const island of Object.values(this.host.world.islands)) {
      for (const player of Object.values(island.players)) {
        this.host.removePlayer(player.id);
        this.slots.set(player.id, this.newSlot(player, player.islandId, loaded?.players.find((p) => p.userId === player.userId)?.transferKeys ?? []));
        this.nextPlayerSerial = Math.max(this.nextPlayerSerial, playerSerial(this.worldId, player.id) + 1);
      }
    }
    this.tickTimer = setInterval(() => this.tickNow(), 1000 / SIMULATION.serverTickHz);
    this.saveTimer = setInterval(() => this.save('autosave'), this.policy.saveIntervalSeconds * 1000);
    this.scheduleEmptyUnload();
  }

  private newSlot(player: SimPlayer, islandId: string, transferKeys: readonly string[] = []): Slot {
    return {
      playerId: player.id,
      userId: player.userId,
      displayName: player.displayName,
      characterId: player.characterId,
      reconnectToken: randomBytes(24).toString('hex'),
      connection: null,
      lastSequence: -1,
      disconnectedAt: null,
      moveInput: null,
      lastSeenIslandId: islandId,
      pendingDisconnectTimer: null,
      parked: player,
      rate: { windowStart: 0, count: 0 },
      transferKeys: [...transferKeys],
      transferBusy: 0,
      transferChain: Promise.resolve(),
    };
  }

  // ---- membership ---------------------------------------------------------

  /** Slots currently occupying a seat: connected or inside the grace period. */
  get activeSlots(): Slot[] {
    return [...this.slots.values()].filter((s) => s.parked === null);
  }

  get connectedSlots(): Slot[] {
    return [...this.slots.values()].filter((s) => s.connection !== null);
  }

  /** Island the party is on: where the first seated player stands, else the first island. */
  activeIslandId(): string {
    for (const s of this.activeSlots) {
      const id = this.host.playerIsland(s.playerId);
      if (id) return id;
    }
    return this.host.world.knownIslandIds[0] ?? '';
  }

  findSlotByToken(token: string): Slot | undefined {
    for (const s of this.slots.values()) if (s.reconnectToken === token) return s;
    return undefined;
  }

  /** True when this account has a live connection in the room (a parked or grace-period slot is not connected). */
  isConnected(userId: string): boolean {
    return [...this.slots.values()].some((s) => s.userId === userId && s.connection !== null && s.connection.isOpen);
  }

  join(input: JoinInput, conn: ClientConnection): JoinResult {
    // the seat check is synchronous, so concurrent hellos for the last slot cannot both pass (04 §14)
    const existing = [...this.slots.values()].find((s) => s.userId === input.userId);
    if (existing) {
      if (existing.parked !== null && !this.freeSeat()) return { ok: false, code: 'WORLD_FULL' };
      return { ok: true, slot: existing, kind: this.attach(existing, conn, undefined, input.satchel) };
    }
    if (!this.freeSeat()) return { ok: false, code: 'WORLD_FULL' };
    const playerId = `${this.worldId}:p${this.nextPlayerSerial}`;
    this.nextPlayerSerial += 1;
    // a new member starts on the first island's starting shore, wherever the party is sailing (M11)
    const player = this.host.addPlayer({ id: playerId, userId: input.userId, characterId: input.characterId, displayName: input.displayName }, this.host.world.knownIslandIds[0]);
    const islandId = player.islandId;
    const slot = this.newSlot(player, islandId);
    slot.parked = null;
    this.slots.set(playerId, slot);
    this.attach(slot, conn, player, input.satchel);
    return { ok: true, slot, kind: 'joined' };
  }

  /**
   * True when a seat is free. "Online" means connected: when the world is full only because of seats held
   * for the reconnect grace, the longest-disconnected one is parked now and its seat taken (M10-01).
   */
  private freeSeat(): boolean {
    if (this.activeSlots.length < this.maxPlayers) return true;
    const held = this.activeSlots.filter((s) => s.connection === null && s.disconnectedAt !== null).sort((a, b) => (a.disconnectedAt ?? 0) - (b.disconnectedAt ?? 0));
    const oldest = held[0];
    if (!oldest) return false;
    this.park(oldest, 'timeout');
    return true;
  }

  /** Checkpoint island per member (parked or live), for the directory's `mine` rows. */
  checkpointIslands(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const s of this.slots.values()) {
      const p = s.parked ?? this.host.player(s.playerId);
      if (p) out[s.userId] = p.checkpoint.islandId;
    }
    return out;
  }

  reconnect(slot: Slot, conn: ClientConnection, satchel?: Satchel): void {
    this.attach(slot, conn, undefined, satchel);
  }

  /** Binds a connection to a slot, restoring a parked player if needed, and sends the welcome. */
  private attach(slot: Slot, conn: ClientConnection, freshPlayer?: SimPlayer, satchel?: Satchel): 'joined' | 'reconnected' {
    if (this.emptyTimer) {
      clearTimeout(this.emptyTimer);
      this.emptyTimer = null;
    }
    if (slot.pendingDisconnectTimer) {
      clearTimeout(slot.pendingDisconnectTimer);
      slot.pendingDisconnectTimer = null;
    }
    const previous = slot.connection;
    slot.connection = null;
    if (previous?.isOpen) previous.send({ type: 'server:error', code: 'SESSION_REPLACED', message: 'this world was opened in another tab or device', fatal: true });
    previous?.close(4000, 'replaced by a new connection');

    let kind: 'joined' | 'reconnected' = freshPlayer ? 'joined' : 'reconnected';
    if (slot.parked) {
      this.host.restorePlayer(slot.parked);
      slot.parked = null;
      kind = 'joined';
    }
    slot.connection = conn;
    slot.lastSequence = -1;
    slot.disconnectedAt = null;
    slot.moveInput = null;
    slot.rate = { windowStart: 0, count: 0 };
    const islandId = this.host.playerIsland(slot.playerId) ?? slot.lastSeenIslandId;
    slot.lastSeenIslandId = islandId;

    conn.onMessage((msg) => {
      // a connection this slot has since replaced (or dropped) must not act for it: its in-flight leave would park the new session
      if (slot.connection !== conn) return;
      if (msg.type === 'client:command') this.handleCommand(slot, msg.command);
      else if (msg.type === 'client:leave') this.leave(slot);
    });
    conn.onClose(() => this.disconnect(slot, conn));

    const snapshot = this.buildSnapshot(islandId);
    if (snapshot) {
      conn.send({
        type: 'server:welcome',
        playerId: slot.playerId,
        joinCode: this.code,
        reconnectToken: slot.reconnectToken,
        world: this.worldRef(),
        satchel: satchel ?? { slots: emptySatchelSlots() },
        snapshot,
        serverTickHz: SIMULATION.serverTickHz,
        snapshotHz: SIMULATION.snapshotHz,
      });
    }
    const player = this.host.player(slot.playerId);
    if (kind === 'joined' && player) this.broadcastIsland(islandId, { type: 'player:joined', player }, slot.playerId);
    else this.broadcastIsland(islandId, { type: 'player:reconnected', playerId: slot.playerId }, slot.playerId);
    this.onActivity(this, slot.userId);
    return kind;
  }

  private disconnect(slot: Slot, conn: ClientConnection): void {
    if (slot.connection !== conn || this.stopped) return;
    slot.connection = null;
    slot.moveInput = null;
    slot.disconnectedAt = Date.now();
    this.save('disconnect'); // a dropped tab holds its seat for the grace period; make the state (and checkpoint) durable now (M11-08)
    const islandId = this.host.playerIsland(slot.playerId);
    if (islandId) this.broadcastIsland(islandId, { type: 'player:disconnected', playerId: slot.playerId, graceSeconds: this.policy.reconnectGraceSeconds });
    slot.pendingDisconnectTimer = setTimeout(() => {
      slot.pendingDisconnectTimer = null;
      this.park(slot, 'timeout');
    }, this.policy.reconnectGraceSeconds * 1000);
    this.scheduleEmptyUnload();
    this.onActivity(this, slot.userId);
  }

  private leave(slot: Slot): void {
    const conn = slot.connection;
    // pack-then-leave: the leave waits for the slot's in-flight transfer so the pack lands before the player is parked (M12)
    if (slot.transferBusy > 0) {
      void slot.transferChain.then(() => {
        if (slot.connection === conn && !this.stopped) this.leaveNow(slot);
      });
      return;
    }
    this.leaveNow(slot);
  }

  private leaveNow(slot: Slot): void {
    const conn = slot.connection;
    slot.connection = null;
    slot.moveInput = null;
    this.park(slot, 'quit');
    // the socket closes only once the parked state is on disk: closing is the client's acknowledgement of the leave (M11-08)
    void this.writes.then(() => conn?.close(1000, 'left'));
    this.scheduleEmptyUnload();
    this.onActivity(this, slot.userId);
  }

  /** Removes the player from the simulation but keeps the slot so the same userId resumes it later. */
  private park(slot: Slot, reason: 'quit' | 'timeout'): void {
    if (slot.pendingDisconnectTimer) {
      clearTimeout(slot.pendingDisconnectTimer);
      slot.pendingDisconnectTimer = null;
    }
    const islandId = this.host.playerIsland(slot.playerId);
    const removed = this.host.removePlayer(slot.playerId);
    if (removed) slot.parked = removed;
    if (islandId) this.broadcastIsland(islandId, { type: 'player:left', playerId: slot.playerId, reason });
    // state and checkpoint are persisted the moment the seat is freed
    if (removed && !this.stopped) {
      this.save(`park:${reason}`);
      this.onActivity(this, slot.userId);
    }
  }

  private scheduleEmptyUnload(): void {
    if (this.stopped || this.emptyTimer || this.connectedSlots.length > 0) return;
    this.emptyTimer = setTimeout(() => {
      this.emptyTimer = null;
      if (this.connectedSlots.length > 0) return;
      this.onUnload(this, this.close());
    }, this.policy.emptyRoomUnloadSeconds * 1000);
  }

  /** Saves, stops the loops and drops every connection. Resolves once the final save is written. */
  close(): Promise<void> {
    if (this.stopped) return this.writes;
    this.save('close');
    this.stopped = true;
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.saveTimer) clearInterval(this.saveTimer);
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    for (const slot of this.slots.values()) {
      if (slot.pendingDisconnectTimer) clearTimeout(slot.pendingDisconnectTimer);
      slot.pendingDisconnectTimer = null;
      slot.connection?.close(1001, 'server shutting down');
      slot.connection = null;
    }
    // a transfer in flight finishes (commit or leave prepared for recovery) before the room counts as closed
    return Promise.all([this.writes, ...this.inflightTransfers]).then(() => undefined);
  }

  /** Resolves when every queued save has been written (or failed and been logged). */
  flush(): Promise<void> {
    return this.writes;
  }

  // ---- commands -----------------------------------------------------------

  handleCommand(slot: Slot, command: PlayerCommand): void {
    const conn = slot.connection;
    if (!conn) return;
    const ack = (result: { status: 'applied' } | { status: 'rejected'; reason: CommandRejectReason }): void => conn.send({ type: 'server:ack', sequence: command.sequence, result });

    const now = Date.now();
    if (now - slot.rate.windowStart >= 1000) slot.rate = { windowStart: now, count: 0 };
    slot.rate.count += 1;
    if (slot.rate.count > MAX_COMMANDS_PER_SECOND) {
      ack({ status: 'rejected', reason: 'RATE_LIMITED' });
      return;
    }
    if (command.sequence <= slot.lastSequence) {
      ack({ status: 'rejected', reason: 'OUT_OF_ORDER' });
      return;
    }
    slot.lastSequence = command.sequence;

    if (command.type === 'player:move') {
      slot.moveInput = { move: command.payload.move, facing: command.payload.facing };
      ack({ status: 'applied' });
      return;
    }
    if (command.type === 'satchel:pack' || command.type === 'satchel:unpack') {
      this.enqueueTransfer(slot, command, conn);
      return;
    }
    const mapped = toWorldCommand(command);
    if (!mapped) {
      ack({ status: 'rejected', reason: 'INVALID_TARGET' });
      return;
    }
    // scenario 11: the source island is persisted before the party leaves it
    if (mapped.type === 'island:travel') this.save('travel');
    const r = this.host.apply({ commandId: command.commandId, playerId: slot.playerId, command: mapped });
    ack(r.accepted ? { status: 'applied' } : { status: 'rejected', reason: toRejectReason(r.reason) });
    const islandId = r.islandId ?? slot.lastSeenIslandId;
    this.dispatch(r.events.map((event) => ({ islandId, event })));
    this.announceUnlock();
  }

  /** Known islands seen by clients; a change (the second guardian fell, D7) is broadcast and checkpointed. */
  private knownIslandCount = -1;

  private announceUnlock(): void {
    const known = this.host.world.knownIslandIds;
    if (this.knownIslandCount < 0) this.knownIslandCount = known.length;
    if (known.length === this.knownIslandCount) return;
    this.knownIslandCount = known.length;
    this.broadcastAll({ type: 'world:known_islands', knownIslandIds: [...known] });
    this.save('checkpoint');
  }

  // ---- loop ---------------------------------------------------------------

  /** One 20 Hz step: movement input, world step, event relay, and a delta every snapshot interval. */
  tickNow(): void {
    if (this.stopped) return;
    const dt = TICK_SECONDS;
    for (const slot of this.slots.values()) {
      if (!slot.connection || !slot.moveInput) continue;
      this.host.move(slot.playerId, normalizeMove(slot.moveInput.move.x, slot.moveInput.move.y), dt);
    }
    const events = this.host.step(dt);
    this.tick += 1;
    this.dispatch(events);
    this.announceUnlock();
    if (this.tick % TICKS_PER_DELTA === 0) this.sendDeltas();
  }

  private dispatch(events: { islandId: string; event: SimEvent }[]): void {
    for (const { islandId, event } of events) {
      if (event.type === 'island:transition') {
        const moved = event.playerIds.map((id) => this.slots.get(id)).filter((s): s is Slot => s !== undefined);
        for (const slot of moved) {
          slot.lastSeenIslandId = event.toIslandId;
          slot.moveInput = null;
          slot.connection?.send({ type: 'server:event', tick: this.tick, islandId: event.fromIslandId, event });
        }
        const snapshot = this.buildSnapshot(event.toIslandId);
        if (snapshot) for (const slot of moved) slot.connection?.send({ type: 'server:event', tick: this.tick, islandId: event.toIslandId, event: { type: 'island:snapshot', snapshot } });
        continue;
      }
      if (event.type === 'command:rejected' || event.type === 'player:checkpoint_set') {
        const target = this.slots.get(event.playerId);
        target?.connection?.send({ type: 'server:event', tick: this.tick, islandId, event });
        if (event.type === 'player:checkpoint_set' && target) {
          this.save('checkpoint'); // a SIGKILL inside the autosave window must not lose a new checkpoint (M11-07)
          this.onActivity(this, target.userId);
        }
        continue;
      }
      if (WORLD_WIDE_EVENTS.has(event.type)) {
        this.broadcastAll(event);
        // progress that must survive a crash: a guardian or Warden kill, a relic in the gate
        if (event.type === 'boss:defeated' && !event.isEcho && event.kind !== 'roaming') this.save('checkpoint');
        if (event.type === 'relic:delivered') this.save('checkpoint');
        continue;
      }
      this.broadcastIsland(islandId, event);
    }
  }

  private broadcastIsland(islandId: string, event: WorldEvent, exceptPlayerId?: string): void {
    for (const slot of this.slots.values()) {
      if (!slot.connection || slot.playerId === exceptPlayerId) continue;
      if (this.host.playerIsland(slot.playerId) !== islandId) continue;
      slot.connection.send({ type: 'server:event', tick: this.tick, islandId, event });
    }
  }

  private broadcastAll(event: WorldEvent): void {
    for (const slot of this.slots.values()) slot.connection?.send({ type: 'server:event', tick: this.tick, islandId: slot.lastSeenIslandId, event });
  }

  private sendDeltas(): void {
    const shared = new Map<string, Pick<DeltaSnapshot, 'players' | 'enemies' | 'removedEntityIds' | 'bosses' | 'bossZones'>>();
    for (const slot of this.slots.values()) {
      if (!slot.connection) continue;
      const islandId = this.host.playerIsland(slot.playerId);
      const sim = islandId ? this.host.island(islandId) : undefined;
      const self = sim?.players[slot.playerId];
      if (!islandId || !sim || !self) continue;
      let island = shared.get(islandId);
      if (!island) {
        island = this.islandDelta(islandId, sim);
        shared.set(islandId, island);
      }
      slot.connection.send({ type: 'server:delta', delta: { tick: this.tick, worldSeconds: sim.worldSeconds, clock: sim.clock, self, ...island } });
    }
  }

  private islandDelta(islandId: string, sim: IslandSim): Pick<DeltaSnapshot, 'players' | 'enemies' | 'removedEntityIds' | 'bosses' | 'bossZones'> {
    const prev = this.tracked.get(islandId) ?? { dead: new Set<string>(), alive: new Set<string>(), caches: new Set(Object.keys(sim.deathCaches)) };
    const alive = new Set<string>();
    const removedEntityIds: string[] = [];
    const dead = new Set<string>();
    const enemies: DeltaSnapshot['enemies'] = [];
    for (const e of Object.values(sim.enemies)) {
      if (e.ai === 'dead') {
        dead.add(e.id);
        if (!prev.dead.has(e.id)) removedEntityIds.push(e.id);
        continue;
      }
      alive.add(e.id);
      enemies.push({ id: e.id, position: e.position, facing: e.facing, health: e.health, ai: e.ai, attack: e.attack, attackDir: e.attackDir, stateUntil: e.stateUntil });
    }
    const caches = new Set(Object.keys(sim.deathCaches));
    for (const id of prev.caches) if (!caches.has(id)) removedEntityIds.push(id);
    // M14: boss summons are deleted outright on a reset (never through `dead`)
    for (const id of prev.alive) if (!alive.has(id) && !dead.has(id)) removedEntityIds.push(id);
    this.tracked.set(islandId, { dead, alive, caches });
    const players: DeltaSnapshot['players'] = Object.values(sim.players).map((p) => ({ id: p.id, position: p.position, facing: p.facing, vitals: p.vitals, lifeState: p.lifeState, gather: p.gather }));
    // M14: full boss and zone lists every delta (an absent boss is gone)
    const bosses = Object.values(sim.bosses ?? {}).map(toBossView);
    const bossZones = (sim.bossZones ?? []).map(toBossZoneView);
    return { players, enemies, removedEntityIds, bosses, bossZones };
  }

  buildSnapshot(islandId: string): IslandSnapshot | null {
    const sim = this.host.island(islandId);
    const island = this.host.metadata(islandId);
    if (!sim || !island) return null;
    const bossWorld = this.host.bossWorld();
    return {
      tick: this.tick,
      island,
      worldSeconds: sim.worldSeconds,
      clock: sim.clock,
      weather: sim.weather,
      players: Object.values(sim.players),
      enemies: Object.values(sim.enemies),
      resourceNodes: Object.values(sim.nodes),
      structures: Object.values(sim.structures),
      deathCaches: Object.values(sim.deathCaches),
      healingZones: sim.healingZones,
      bosses: Object.values(sim.bosses ?? {}).map(toBossView),
      bossZones: (sim.bossZones ?? []).map(toBossZoneView),
      ...(bossWorld ? { bossWorld } : {}),
      // per-world discovery is persisted in a later milestone; clients get a fresh map for now
      discovery: createMapDiscovery(islandId, sim.bounds),
    };
  }

  /**
   * M13: makes the final island sailable (M14 calls this when the second guardian falls). Broadcasts the new known-island list to
   * everyone connected and writes a checkpoint save so the unlock survives a crash. Returns false when nothing changed.
   */
  unlockFinalIsland(): boolean {
    if (!this.host.unlockFinalIsland()) return false;
    this.knownIslandCount = this.host.world.knownIslandIds.length;
    this.broadcastAll({ type: 'world:known_islands', knownIslandIds: [...this.host.world.knownIslandIds] });
    this.save('checkpoint');
    return true;
  }

  worldRef(): WorldRef {
    return { id: this.worldId, seed: this.seed, generatorVersion: GENERATOR_VERSION, schemaVersion: SAVE_SCHEMA_VERSION, catalogueVersion: CATALOGUE_VERSION, knownIslandIds: [...this.host.world.knownIslandIds], islandPlan: this.host.islandPlan.map((p) => ({ ...p })) };
  }

  // ---- persistence --------------------------------------------------------

  /** Monotonic per room; the log shows whether writes land in order. */
  private saveSeq = 0;

  private logLine(evt: string, fields: Record<string, unknown>): void {
    this.policy.log?.(JSON.stringify({ evt, worldId: this.worldId, ...fields }));
  }

  private static playerSummary(players: readonly { userId: string; state: { inventory: { slots: readonly unknown[] }; islandId: string; checkpoint: { kind: string; islandId: string } } }[]) {
    return players.map((p) => ({ user: p.userId, stacks: p.state.inventory.slots.filter(Boolean).length, island: p.state.islandId, cp: `${p.state.checkpoint.kind}@${p.state.checkpoint.islandId}` }));
  }

  save(reason = 'manual'): WorldSave {
    const now = Date.now();
    const base = this.host.toSave({ worldId: this.worldId, name: this.name, seed: this.seed, hostUserId: this.hostUserId, createdAt: this.createdAt, now, activeIslandId: this.activeIslandId() }, this.lastSave ?? undefined);
    // parked players are out of the sim but still belong to the world
    const keys = new Map([...this.slots.values()].map((s) => [s.userId, s.transferKeys]));
    const players = base.players.map((p) => ({ ...p, transferKeys: [...(keys.get(p.userId) ?? [])] }));
    for (const slot of this.slots.values()) {
      if (slot.parked && !players.some((p) => p.userId === slot.userId)) players.push(toPlayerSave(slot.parked, now, slot.transferKeys));
    }
    const save: WorldSave = { ...base, players };
    this.lastSave = save;
    this.saveSeq += 1;
    const seq = this.saveSeq;
    this.logLine('save:queued', { reason, seq, players: Room.playerSummary(players) });
    // the snapshot is taken now (scenario 11 ordering); the write itself is queued behind earlier ones
    const written = this.writes
      .then(() => this.store.save(this.worldId, save))
      .then(
        () => {
          this.logLine('save:written', { reason, seq });
          if (!this.stopped) this.broadcastAll({ type: 'world:saved', at: now });
          return true;
        },
        (err: unknown) => {
          console.error(`save failed for ${this.worldId}:`, err instanceof Error ? err.message : err);
          return false;
        },
      );
    this.lastWrite = written;
    this.writes = written.then(() => undefined);
    return save;
  }

  /** Settles with whether the most recently queued save reached the store. */
  private lastWrite: Promise<boolean> = Promise.resolve(true);

  /** Queues a save and waits until one taken now is on disk, retrying a failed write while the room lives. Returns false only if the room stopped first. */
  private async saveDurable(reason: string): Promise<boolean> {
    for (;;) {
      this.save(reason);
      if (await this.lastWrite) return true;
      if (this.stopped) return false;
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  // ---- satchel transfers (M12) --------------------------------------------

  private enqueueTransfer(slot: Slot, command: Extract<PlayerCommand, { type: 'satchel:pack' | 'satchel:unpack' }>, conn: ClientConnection): void {
    const ack = (result: { status: 'applied' } | { status: 'rejected'; reason: CommandRejectReason }): void => conn.send({ type: 'server:ack', sequence: command.sequence, result });
    slot.transferBusy += 1;
    const run: Promise<void> = slot.transferChain
      .then(() => this.runTransfer(slot, command, ack))
      .catch((err: unknown) => {
        console.error(`transfer ${command.commandId} failed:`, err instanceof Error ? err.message : err);
        ack({ status: 'rejected', reason: 'SATCHEL_UNAVAILABLE' });
      })
      .finally(() => {
        slot.transferBusy -= 1;
        this.inflightTransfers.delete(run);
      });
    slot.transferChain = run;
    this.inflightTransfers.add(run);
  }

  private sendSatchel(slot: Slot, satchel: Satchel, transfer: { key: string; direction: 'pack' | 'unpack'; satchelSlot: number; stack: SatchelStack; replayed: boolean } | null): void {
    slot.connection?.send({ type: 'server:satchel', update: { satchel, transfer } });
  }

  private async step(step: TransferStep, record: TransferRecord): Promise<void> {
    await this.policy.onTransferStep?.(step, record);
  }

  /** Why an unpack cannot happen for this player right now (alive, at a checkpoint site), or null. */
  private unpackBlock(player: SimPlayer): CommandRejectReason | null {
    if (player.lifeState !== 'alive') return 'NOT_ALIVE';
    const sim = this.host.island(player.islandId);
    if (!sim || !isNearCheckpointSite(sim, player, this.host.ctx.env(player.islandId)?.waystones ?? [], this.host.content)) return 'NOT_AT_CHECKPOINT';
    return null;
  }

  private async answerExisting(slot: Slot, command: Extract<PlayerCommand, { type: 'satchel:pack' | 'satchel:unpack' }>, rec: TransferRecord, ack: (r: { status: 'applied' } | { status: 'rejected'; reason: CommandRejectReason }) => void): Promise<void> {
    const wanted = command.type === 'satchel:pack' ? 'pack' : 'unpack';
    const named = command.payload.satchelSlot;
    if (rec.worldId !== this.worldId || rec.direction !== wanted || (named !== null && named !== rec.satchelSlot)) return ack({ status: 'rejected', reason: 'TRANSFER_KEY_REUSED' });
    if (rec.state === 'aborted') return ack({ status: 'rejected', reason: 'TRANSFER_ABORTED' });
    if (rec.state === 'prepared') return ack({ status: 'rejected', reason: 'BUSY' });
    this.sendSatchel(slot, { slots: await this.satchels.readSatchel(slot.userId) }, { key: rec.key, direction: rec.direction, satchelSlot: rec.satchelSlot, stack: rec.stack, replayed: true });
    ack({ status: 'applied' });
  }

  private async runTransfer(slot: Slot, command: Extract<PlayerCommand, { type: 'satchel:pack' | 'satchel:unpack' }>, ack: (r: { status: 'applied' } | { status: 'rejected'; reason: CommandRejectReason }) => void): Promise<void> {
    const reject = (reason: CommandRejectReason): void => ack({ status: 'rejected', reason });
    const { userId } = slot;
    const key = command.commandId;
    const co = this.transfers;
    if (this.stopped) return reject('SATCHEL_UNAVAILABLE');

    // a key that already exists answers from the stored row, before anything is validated against current state
    let existing = await this.satchels.findTransfer(userId, key);
    if (existing?.state === 'prepared' && !co.isInflight(userId, key)) {
      await co.recover({ userId });
      existing = await this.satchels.findTransfer(userId, key);
    }
    if (existing) return this.answerExisting(slot, command, existing, ack);

    const player = this.host.player(slot.playerId);
    if (!player) return reject('INVALID_TARGET');
    let begin: (now: number) => Promise<import('@ashen/accounts').BeginTransferResult>;
    if (command.type === 'satchel:pack') {
      const stack = stackAt(player, command.payload.source);
      if (!stack) return reject('UNKNOWN_STACK');
      if (packBlockReason(this.host.content.item(stack.itemId)) !== null) return reject('NOT_PACKABLE');
      begin = (now) => this.satchels.beginTransfer({ key, userId, worldId: this.worldId, direction: 'pack', satchelSlot: command.payload.satchelSlot, stack, now });
    } else {
      const blocked = this.unpackBlock(player);
      if (blocked) return reject(blocked);
      const held = (await this.satchels.readSatchel(userId))[command.payload.satchelSlot];
      if (!held) return reject('SATCHEL_SLOT_EMPTY');
      if (!withWholeStack(player.inventory, held, (id) => this.host.content.item(id))) return reject('INVENTORY_FULL');
      begin = (now) => this.satchels.beginTransfer({ key, userId, worldId: this.worldId, direction: 'unpack', satchelSlot: command.payload.satchelSlot, now });
    }

    co.markInflight(userId, key);
    let result = await begin(Date.now());
    if (result.kind === 'pending' && !co.isInflight(userId, result.key)) {
      // a row left by a dead room (or another process crash): resolve it, tell the client the satchel may have changed, then try again
      await co.recover({ userId });
      this.sendSatchel(slot, { slots: await this.satchels.readSatchel(userId) }, null);
      result = await begin(Date.now());
    }
    if (result.kind !== 'begun') {
      co.clearInflight(userId, key);
      if (result.kind === 'replay') return this.answerExisting(slot, command, result.record, ack);
      return reject(result.kind === 'key_reused' ? 'TRANSFER_KEY_REUSED' : result.kind === 'pending' ? (co.isInflight(userId, result.key) ? 'BUSY' : 'SATCHEL_UNAVAILABLE') : result.kind === 'full' ? 'SATCHEL_FULL' : 'SATCHEL_SLOT_EMPTY');
    }
    const rec = result.record;
    co.logStep('begin', rec);
    const abort = async (reason: CommandRejectReason): Promise<void> => {
      await this.satchels.abortTransfer(userId, key, Date.now());
      co.clearInflight(userId, key);
      co.logStep('abort', rec, { reason });
      reject(reason);
    };
    try {
      await this.step('begun', rec);

      // the begin was asynchronous: re-read the player and re-check before touching the sim
      const current = this.host.player(slot.playerId);
      if (this.stopped || !current) return await abort('INVALID_TARGET');
      let next: SimPlayer;
      if (command.type === 'satchel:pack') {
        const source = command.payload.source;
        const now = stackAt(current, source);
        if (!now || !isDeepStrictEqual(now, rec.stack)) return await abort('UNKNOWN_STACK');
        next = withoutStack(current, source);
      } else {
        const blocked = this.unpackBlock(current);
        if (blocked) return await abort(blocked);
        const inventory = withWholeStack(current.inventory, rec.stack, (id) => this.host.content.item(id));
        if (!inventory) return await abort('INVENTORY_FULL');
        next = { ...current, inventory };
      }
      // from here the sim holds the move; the transfer is resolved by commit, or left prepared for recovery
      this.mutateIsland(current.islandId, (sim) => ({ ...sim, players: { ...sim.players, [current.id]: next } }));
      slot.transferKeys = [...slot.transferKeys, key].slice(-TRANSFER_KEYS_KEPT);
    } catch (err) {
      co.clearInflight(userId, key);
      throw err;
    }
    try {
      await this.step('mutated', rec);
      if (!(await this.saveDurable('transfer'))) {
        co.logStep('stuck', rec, { reason: 'room stopped before the save landed' });
        return reject('SATCHEL_UNAVAILABLE');
      }
      await this.step('saved', rec);
      const done = await this.satchels.commitTransfer(userId, key, Date.now());
      co.clearInflight(userId, key);
      co.logStep('commit', rec);
      await this.step('committed', rec);
      const satchel = { slots: done.slots };
      this.sendSatchel(slot, satchel, { ...done.transfer, replayed: false });
      ack({ status: 'applied' });
      this.publishSatchel?.(userId, satchel, this);
    } catch (err) {
      // the row stays prepared and owned by this process (the account is blocked, BUSY) until recovery at the next start or room load
      co.logStep('stuck', rec, { reason: err instanceof Error ? err.message : String(err) });
      reject('SATCHEL_UNAVAILABLE');
    }
  }

  /** Pushes the account's current satchel to this room's connection for `userId` (another room committed a transfer). */
  pushSatchel(userId: string, satchel: Satchel): void {
    for (const slot of this.slots.values()) if (slot.userId === userId) this.sendSatchel(slot, satchel, null);
  }

  // ---- test hooks (not reachable from the wire) ----------------------------

  private mutateIsland(islandId: string, fn: (sim: IslandSim) => IslandSim): void {
    const sim = this.host.island(islandId);
    if (!sim) return;
    this.host.world = { ...this.host.world, islands: { ...this.host.world.islands, [islandId]: fn(sim) } };
  }

  teleport(playerId: string, position: Vec2): void {
    const islandId = this.host.playerIsland(playerId);
    if (!islandId) return;
    this.mutateIsland(islandId, (sim) => {
      const p = sim.players[playerId];
      return p ? { ...sim, players: { ...sim.players, [playerId]: { ...p, position: { ...position } } } } : sim;
    });
  }

  grant(playerId: string, items: readonly ItemStack[]): void {
    const islandId = this.host.playerIsland(playerId);
    if (!islandId) return;
    this.mutateIsland(islandId, (sim) => {
      const p = sim.players[playerId];
      if (!p) return sim;
      const inventory = addItems(p.inventory, items, (id) => this.host.content.item(id)).inventory;
      return { ...sim, players: { ...sim.players, [playerId]: { ...p, inventory } } };
    });
  }

  /** Moors a raft dock at the island's arrival point and stands the player beside it. */
  spawnDock(playerId: string): StructureState | null {
    const islandId = this.host.playerIsland(playerId);
    const sim = islandId ? this.host.island(islandId) : undefined;
    const env = islandId ? this.host.ctx.env(islandId) : undefined;
    if (!islandId || !sim || !env) return null;
    const arrival = arrivalPoint(sim, env, this.host.content);
    const dock: StructureState = { id: `${islandId}:structure:${sim.nextSerial}`, ownerPlayerId: playerId, structureId: 'raft_dock', tile: arrival.origin, rotation: arrival.rotation };
    this.mutateIsland(islandId, (s) => ({ ...s, nextSerial: s.nextSerial + 1, structures: { ...s.structures, [dock.id]: dock } }));
    this.teleport(playerId, tileCenter(arrival.standTile.tx, arrival.standTile.ty));
    return dock;
  }
}
