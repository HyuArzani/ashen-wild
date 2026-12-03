import { randomBytes } from 'node:crypto';
import {
  SIMULATION,
  TICK_SECONDS,
  addItems,
  arrivalPoint,
  emptySatchelSlots,
  normalizeMove,
  tileCenter,
  type Facing,
  type IslandSim,
  type ItemStack,
  type SimEvent,
  type SimPlayer,
  type StorageRef,
  type StructureState,
  type Vec2,
  type WorldCommand,
} from '@ashen/game-core';
import { CATALOGUE_VERSION, type IslandTemplateId } from '@ashen/game-data';
import {
  CommandRejectReasonSchema,
  SAVE_SCHEMA_VERSION,
  WorldHost,
  toPlayerSave,
  type CommandRejectReason,
  type ContainerRef,
  type DeltaSnapshot,
  type IslandSnapshot,
  type PlayerCommand,
  type WorldEvent,
  type WorldRef,
  type WorldSave,
} from '@ashen/protocol';
import { GENERATOR_VERSION, createMapDiscovery } from '@ashen/worldgen';
import type { ClientConnection } from './connection';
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
}

export interface RoomPolicy {
  reconnectGraceSeconds: number;
  emptyRoomUnloadSeconds: number;
  saveIntervalSeconds: number;
  /** One JSON line per save and per load (M11-09 diagnostics). Defaults to console.log in the server; tests pass a no-op. */
  log?: (line: string) => void;
}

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
}

export type JoinResult = { ok: true; slot: Slot; kind: 'joined' | 'reconnected' } | { ok: false; code: 'WORLD_FULL' };

export const MAX_COMMANDS_PER_SECOND = 60;

const TICKS_PER_DELTA = Math.max(1, Math.round(SIMULATION.serverTickHz / SIMULATION.snapshotHz));

function playerSerial(worldId: string, playerId: string): number {
  const prefix = `${worldId}:p`;
  const n = playerId.startsWith(prefix) ? Number(playerId.slice(prefix.length)) : NaN;
  return Number.isInteger(n) ? n : 0;
}

export function toWorldCommand(c: PlayerCommand): WorldCommand | null {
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
  }
}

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
  private readonly tracked = new Map<string, { dead: Set<string>; caches: Set<string> }>();

  constructor(opts: RoomOptions) {
    this.code = opts.code;
    this.seed = opts.seed;
    this.templateId = opts.templateId;
    this.worldId = opts.worldId;
    this.name = opts.name;
    this.maxPlayers = opts.maxPlayers;
    this.store = opts.store;
    this.policy = opts.policy;
    this.onUnload = opts.onUnload;
    this.onActivity = opts.onActivity;
    const loaded = opts.loaded;
    this.lastSave = loaded;
    this.logLine('room:load', { save: loaded !== null, schemaVersion: loaded?.schemaVersion ?? null, updatedAt: loaded?.world.updatedAt ?? null, players: Room.playerSummary(loaded?.players ?? []) });
    this.hostUserId = loaded?.world.hostUserId ?? opts.hostUserId;
    this.createdAt = loaded?.world.createdAt ?? Date.now();
    this.host = new WorldHost({ seed: opts.seed, startTemplateId: opts.templateId, save: loaded });
    // saved players wait parked until their userId joins; nobody idles in the sim
    for (const island of Object.values(this.host.world.islands)) {
      for (const player of Object.values(island.players)) {
        this.host.removePlayer(player.id);
        this.slots.set(player.id, this.newSlot(player, player.islandId));
        this.nextPlayerSerial = Math.max(this.nextPlayerSerial, playerSerial(this.worldId, player.id) + 1);
      }
    }
    this.tickTimer = setInterval(() => this.tickNow(), 1000 / SIMULATION.serverTickHz);
    this.saveTimer = setInterval(() => this.save('autosave'), this.policy.saveIntervalSeconds * 1000);
    this.scheduleEmptyUnload();
  }

  private newSlot(player: SimPlayer, islandId: string): Slot {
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
      return { ok: true, slot: existing, kind: this.attach(existing, conn) };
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
    this.attach(slot, conn, player);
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

  reconnect(slot: Slot, conn: ClientConnection): void {
    this.attach(slot, conn);
  }

  /** Binds a connection to a slot, restoring a parked player if needed, and sends the welcome. */
  private attach(slot: Slot, conn: ClientConnection, freshPlayer?: SimPlayer): 'joined' | 'reconnected' {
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
        satchel: { slots: emptySatchelSlots() }, // M12 contract phase placeholder; the build phase reads the account satchel here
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
    return this.writes;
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
    const shared = new Map<string, Pick<DeltaSnapshot, 'players' | 'enemies' | 'removedEntityIds'>>();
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

  private islandDelta(islandId: string, sim: IslandSim): Pick<DeltaSnapshot, 'players' | 'enemies' | 'removedEntityIds'> {
    const prev = this.tracked.get(islandId) ?? { dead: new Set<string>(), caches: new Set(Object.keys(sim.deathCaches)) };
    const removedEntityIds: string[] = [];
    const dead = new Set<string>();
    const enemies: DeltaSnapshot['enemies'] = [];
    for (const e of Object.values(sim.enemies)) {
      if (e.ai === 'dead') {
        dead.add(e.id);
        if (!prev.dead.has(e.id)) removedEntityIds.push(e.id);
        continue;
      }
      enemies.push({ id: e.id, position: e.position, facing: e.facing, health: e.health, ai: e.ai, attack: e.attack, attackDir: e.attackDir, stateUntil: e.stateUntil });
    }
    const caches = new Set(Object.keys(sim.deathCaches));
    for (const id of prev.caches) if (!caches.has(id)) removedEntityIds.push(id);
    this.tracked.set(islandId, { dead, caches });
    const players: DeltaSnapshot['players'] = Object.values(sim.players).map((p) => ({ id: p.id, position: p.position, facing: p.facing, vitals: p.vitals, lifeState: p.lifeState, gather: p.gather }));
    return { players, enemies, removedEntityIds };
  }

  buildSnapshot(islandId: string): IslandSnapshot | null {
    const sim = this.host.island(islandId);
    const island = this.host.metadata(islandId);
    if (!sim || !island) return null;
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
      // per-world discovery is persisted in a later milestone; clients get a fresh map for now
      discovery: createMapDiscovery(islandId, sim.bounds),
    };
  }

  worldRef(): WorldRef {
    return { id: this.worldId, seed: this.seed, generatorVersion: GENERATOR_VERSION, schemaVersion: SAVE_SCHEMA_VERSION, catalogueVersion: CATALOGUE_VERSION, knownIslandIds: [...this.host.world.knownIslandIds] };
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
    const players = [...base.players];
    for (const slot of this.slots.values()) {
      if (slot.parked && !players.some((p) => p.userId === slot.userId)) players.push(toPlayerSave(slot.parked, now));
    }
    const save: WorldSave = { ...base, players };
    this.lastSave = save;
    this.saveSeq += 1;
    const seq = this.saveSeq;
    this.logLine('save:queued', { reason, seq, players: Room.playerSummary(players) });
    // the snapshot is taken now (scenario 11 ordering); the write itself is queued behind earlier ones
    this.writes = this.writes
      .then(() => this.store.save(this.worldId, save))
      .then(
        () => {
          this.logLine('save:written', { reason, seq });
          if (!this.stopped) this.broadcastAll({ type: 'world:saved', at: now });
        },
        (err: unknown) => console.error(`save failed for ${this.worldId}:`, err instanceof Error ? err.message : err),
      );
    return save;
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
