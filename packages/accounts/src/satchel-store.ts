import type { SatchelStack, SatchelSlots } from '@ashen/game-core';
import type { SatchelTransfer, TransferDirection } from '@ashen/protocol';

/**
 * Satchel and transfer storage (M12; 02 §18, 04 §15, ADR 0005). Signatures and
 * the written protocol only in the contract phase; the file and Postgres
 * implementations land in the build phase.
 *
 * ===========================================================================
 * TRANSFER AND RECOVERY PROTOCOL
 * ===========================================================================
 *
 * WRITERS. The game server is the only writer of satchel and transfer data
 * (the web app reads the satchel for GET /api/me and never writes). The room
 * is the only writer of a world save. Each store call below is atomic on its
 * own; nothing spans the satchel store and the world save. The protocol makes
 * that safe with a write-ahead transfer record and one rule:
 *
 *   A transfer is APPLIED to the world if and only if its key is in the
 *   `transferKeys` of that player's entry in the world save on disk.
 *   The satchel side is always rolled to match that fact.
 *
 * The room adds the key to the player's `transferKeys` in the same synchronous
 * step as the inventory mutation, so any save snapshot holds both or neither;
 * the save write is one atomic file rename (or one row upsert in Postgres).
 * That save write is the commit point of the transfer. The satchel store is
 * then brought into line (step 5) or rolled back (recovery).
 *
 * ONE PENDING TRANSFER PER ACCOUNT. `beginTransfer` fails with `pending` while
 * the user has a `prepared` row (file store: checked inside the same
 * synchronous read-modify-write of the user's file; Postgres: a partial unique
 * index on (user_id) where state = 'prepared'). This serialises one account
 * across every room in the process, and across processes, without a mutex. The
 * second room replies SATCHEL_UNAVAILABLE (BUSY when it knows the other room
 * is live); the client retries with the same commandId.
 *
 * FILE LAYOUT. satchels/<userId>.json holds { slots, transfers } in ONE file,
 * so "satchel slots changed" and "transfer state changed" are a single atomic
 * rename. Newest 200 resolved transfers are kept for replay; prepared rows are
 * never pruned. Postgres: ashen_satchels (rows), ashen_satchel_transfers.
 *
 * PACK (inventory/equipment -> satchel), room code in order:
 *   0. Validate from the room's own state, nothing from the client but slot
 *      names: player seated (dead or alive is fine, 'respawning' too), source
 *      slot holds a stack (UNKNOWN_STACK), packBlockReason(item) is null
 *      (NOT_PACKABLE). Read the stack object from the sim.
 *   1. beginTransfer({ key, userId, worldId, direction: 'pack', satchelSlot
 *      (null = lowest free), stack }). Store, atomically: replay of the same
 *      key returns the stored record; a key used for something else is
 *      `key_reused`; `pending`; `full` (no free / occupied slot). Otherwise it
 *      writes the row state='prepared' carrying the FULL stack and the chosen
 *      slot. The satchel slots are NOT changed yet.
 *   2. Room mutates the sim, synchronously. First it re-reads the source: the
 *      begin was asynchronous, so if the slot no longer holds a stack deeply
 *      equal to the one in the row (dropped, crafted, swapped), or the player
 *      is gone, it calls abortTransfer and rejects UNKNOWN_STACK with nothing
 *      mutated. Otherwise: remove the stack from the source (unequip if
 *      equipped, clear hotbar refs to it) and append `key` to the slot's
 *      transferKeys (cap TRANSFER_KEYS_KEPT, newest last).
 *   3. Room queues a world save and awaits that write (a save snapshot taken
 *      at or after step 2 contains the key). A failed write is retried by the
 *      normal save queue; the transfer waits, the account stays blocked.
 *   4. (same moment as 3 returning) -- commit point passed: the world save
 *      lacks the stack and carries the key.
 *   5. commitTransfer(userId, key): satchel slot := stack and row :=
 *      'committed', one atomic write. Room sends `server:satchel` then the
 *      applied ack.
 *
 *  Durable state after each step and what the next load does:
 *   after 1 (crash before 2/3 landed): row prepared; world save still holds
 *     the stack, key absent -> recovery sees key absent -> abortTransfer. The
 *     stack stays in the world, satchel unchanged. Nothing lost, no copy.
 *   after 2 (memory only, crash before the save write): same as after 1; the
 *     mutation was never durable.
 *   during 3 (crash inside the write): the rename either happened (-> "after
 *     3") or not (-> "after 1"). Never half.
 *   after 3/4, before 5: row prepared; world save lacks the stack and has the
 *     key; satchel lacks it. Recovery sees key present -> commitTransfer
 *     (roll forward). The stack is in the satchel exactly once. The stack came
 *     from the row, not from the world, so nothing is needed from the sim.
 *   after 5: row committed, satchel holds it, world lacks it. Nothing to do.
 *     A client that resends the key gets the stored result (`replayed`).
 *
 * UNPACK (satchel -> inventory), room code in order:
 *   0. Validate: player seated, alive (NOT_ALIVE), within
 *      SATCHEL_UNPACK_RANGE_UNITS of a waystone POI on the current island, a
 *      campfire (camp_anchor) the player owns, or the island spawn
 *      (NOT_AT_CHECKPOINT). The slot must hold a stack (SATCHEL_SLOT_EMPTY)
 *      and `canAddAll(inventory, [stack])` must hold (INVENTORY_FULL). The
 *      stack is read from the store (readSatchel), never from the client.
 *   1. beginTransfer({ key, userId, worldId, direction: 'unpack', satchelSlot })
 *      The store reads the slot itself, and writes the row prepared with the
 *      stack it found (`empty` if none; the satchel slot is NOT cleared yet).
 *   2. Room mutates the sim, synchronously, using the stack from the returned
 *      record: addItems with the normal rules, all or nothing (if the stack no
 *      longer fits because the inventory changed in the meantime, the room
 *      calls abortTransfer and rejects INVENTORY_FULL; nothing was mutated),
 *      and append `key` to transferKeys.
 *   3. Room queues a world save and awaits that write. Commit point.
 *   5. commitTransfer(userId, key): satchel slot := null, row := 'committed',
 *      one atomic write. Room sends `server:satchel` then the applied ack.
 *
 *  Durable state after each step and what the next load does:
 *   after 1 / 2 (before the save lands): row prepared; world save lacks the
 *     key and the stack; satchel still holds it -> recovery: key absent ->
 *     abortTransfer. The stack stays in the satchel exactly once.
 *   during 3: atomic, as for pack.
 *   after 3, before 5: row prepared; world save HAS the stack and the key;
 *     satchel still HAS the stack (two durable copies) -> recovery: key present
 *     -> commitTransfer clears the satchel slot. One copy remains, in the
 *     world. This is the only moment two durable copies exist. It is not
 *     exploitable: while the row is prepared no further transfer for the
 *     account can begin (`pending`), a server restart runs recovery before
 *     any socket is accepted, and the web app only reads. The directory
 *     header may still show the stack until recovery commits (a read, not a
 *     transfer).
 *   after 5: done; resend returns the stored result.
 *
 * WHEN RECOVERY RUNS. (a) Game server start, before it accepts connections:
 *   for each row from listPending(), load the world's save through the world
 *   store (the room need not be loaded) and apply the rule above.
 * (b) Room load, for that world's pending rows, again (a prepared row can
 *   appear after (a) when a room dies mid-transfer in a live process and its
 *   crash handler unloads it; the room's final save is awaited before unload
 *   so normally the transfer commits first).
 * (c) Before any beginTransfer of the same user: if the user has a prepared
 *   row left by a dead room (no live room owns it), recover it first.
 * A world with NO save, or a save without the key, ABORTS the transfer in
 *   both directions. (A brand-new world whose first save never landed comes
 *   back with a freshly created player holding the starting kit again, so
 *   committing a prepared pack there would put a second copy of a starting
 *   item in the satchel.) World destruction (M15) must therefore drain a
 *   world's pending transfers (recover({ worldId }) with its rooms closed)
 *   BEFORE it deletes the save.
 *
 * WHY NO DUPLICATE AND NO LOSS. The stack lives in exactly one of: world
 * save, satchel, or the prepared row. The row always carries the complete
 * stack, so neither side's state is needed to finish. Whether the world side
 * happened is decided by one atomic fact (the key in the saved player) and
 * the satchel side is derived from it, by an idempotent step. Pack: the stack
 * is never in the satchel before it has left the world save; between those
 * two it exists only in the row, and recovery completes it. Unpack: the stack
 * leaves the satchel only after it is in the world save; between those two it
 * exists in both places but a prepared row blocks all use of the satchel copy.
 * commit and abort are idempotent, abort refuses a committed row, commit
 * refuses an aborted row. The same key cannot move two stacks (unique key per
 * user); a replay returns the stored result.
 *
 * RESIDUAL WINDOWS (honest list):
 *  1. A world save write that fails for good (disk full) leaves the transfer
 *     prepared and the account blocked until it succeeds or the process dies
 *     (then it aborts). The in-memory room shows the move meanwhile.
 *  2. Restoring a world save from a backup older than a committed transfer
 *     re-creates the stack in the world while the satchel no longer has it
 *     (pack) or still has it (unpack): a rollback of storage, outside this
 *     protocol. The Postgres single-transaction variant in 04 §15 has the
 *     same property.
 *  3. Two game-server processes writing one data dir are unsupported on the
 *     file store (single writer). On Postgres the unique partial index still
 *     stops two prepared rows per user.
 *  4. Replay history is bounded (200 on files, kept forever in Postgres): a
 *     resend of a key older than 200 later transfers would not be recognised.
 *     A resend arrives within seconds in practice.
 * No gap loses or duplicates an item in a single crash.
 *
 * LEAVE. `client:leave` is processed after the slot's in-flight transfer
 * finishes (the room chains it on the slot's transfer promise) so that
 * pack-then-leave packs before the player is parked. The server does not
 * depend on the leave arriving: a pack with no leave simply moves the stack.
 * A room does not unload while it has a prepared row of its own.
 *
 * POSTGRES. Same protocol and same method calls. beginTransfer, commitTransfer
 * and abortTransfer are each one transaction (select ... for update on the
 * user's satchel rows). The mega-transaction of 04 §15 (sim mutation +
 * transfer + satchel + player save in one tx) is NOT used: the world save is
 * written by the room's save queue and one code path serves both stores.
 * ===========================================================================
 */

export const TRANSFER_HISTORY_KEPT = 200;

export type TransferState = 'prepared' | 'committed' | 'aborted';

export interface TransferRecord {
  /** The command's commandId. Unique per user. */
  key: string;
  userId: string;
  worldId: string;
  direction: TransferDirection;
  satchelSlot: number;
  /** The whole stack moved, exactly as it was (durability and any per-instance state included). */
  stack: SatchelStack;
  state: TransferState;
  createdAt: number;
  /** Set when state becomes committed or aborted. */
  resolvedAt: number | null;
}

export interface BeginPackInput {
  key: string;
  userId: string;
  worldId: string;
  direction: 'pack';
  /** Null picks the lowest free slot. */
  satchelSlot: number | null;
  /** Read by the room from the sim. */
  stack: SatchelStack;
  now: number;
}

export interface BeginUnpackInput {
  key: string;
  userId: string;
  worldId: string;
  direction: 'unpack';
  satchelSlot: number;
  now: number;
}

export type BeginTransferInput = BeginPackInput | BeginUnpackInput;

export type BeginTransferResult =
  /** Row written as prepared. `record.satchelSlot` and `record.stack` are what the room must apply. */
  | { kind: 'begun'; record: TransferRecord }
  /** This key already exists for this user with the same world, direction and (when named) slot. Return its stored outcome; do not mutate. */
  | { kind: 'replay'; record: TransferRecord }
  /** Reject: key exists with a different world, direction or slot. */
  | { kind: 'key_reused' }
  /** Reject: the user has another prepared transfer (`key` of that row). */
  | { kind: 'pending'; key: string }
  /** Reject pack: no free slot, or the named slot is occupied. */
  | { kind: 'full' }
  /** Reject unpack: the named slot is empty. */
  | { kind: 'empty' };

export interface SatchelStore {
  readonly label: string;
  /** Four slots; a user with no row gets four nulls. */
  readSatchel(userId: string): Promise<SatchelSlots>;
  findTransfer(userId: string, key: string): Promise<TransferRecord | null>;
  /** Every prepared row (all users), oldest first; optionally for one world or one user. */
  listPending(filter?: { worldId?: string; userId?: string }): Promise<TransferRecord[]>;
  /** Step 1. Atomic; see the protocol. Never changes the satchel slots. */
  beginTransfer(input: BeginTransferInput): Promise<BeginTransferResult>;
  /**
   * Step 5. One atomic write: applies the slot change (pack: slot := stack,
   * unpack: slot := null) and sets state 'committed'. Idempotent for a committed
   * row; throws for an aborted or unknown row. Returns the new satchel and the
   * transfer for `server:satchel`.
   */
  commitTransfer(userId: string, key: string, now: number): Promise<{ slots: SatchelSlots; transfer: Omit<SatchelTransfer, 'replayed'> }>;
  /** Marks a prepared row aborted; satchel untouched. Idempotent for an aborted row; throws for a committed or unknown row. */
  abortTransfer(userId: string, key: string, now: number): Promise<void>;
  close(): Promise<void>;
}

/** What the web app may use (`GET /api/me`): read only. */
export type SatchelReader = Pick<SatchelStore, 'readSatchel'>;
