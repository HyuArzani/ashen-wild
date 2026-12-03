import type { SatchelStore, TransferRecord } from '@ashen/accounts';
import type { WorldSaveStore } from './store';

/**
 * Process-wide transfer bookkeeping and crash recovery for the satchel (M12).
 * The protocol is written at the top of packages/accounts/src/satchel-store.ts;
 * the rule applied here is: a prepared transfer is APPLIED iff its key is in the
 * saved player's `transferKeys`. A missing world save, or a save without the key,
 * ABORTS the transfer in both directions. (A brand-new world whose first save
 * never landed comes back with a fresh starting kit, so committing a pack would
 * duplicate a starting item.)
 *
 * M15 NOTE: destroying a world (Aftermath end) deletes its save. It must first
 * drain that world's pending transfers (`recover({ worldId })` after the rooms
 * are closed), otherwise a prepared row would be aborted for want of a save even
 * though the world side had happened (a pack whose key was in the old save).
 */
export class TransferCoordinator {
  /** `userId\0key` of transfers this process is running right now. A prepared row NOT in this set belongs to a dead room. */
  private readonly inflight = new Set<string>();

  constructor(
    readonly satchels: SatchelStore,
    private readonly saves: WorldSaveStore,
    private readonly log: (line: string) => void = () => {},
  ) {}

  private id(userId: string, key: string): string {
    return `${userId}\0${key}`;
  }

  isInflight(userId: string, key: string): boolean {
    return this.inflight.has(this.id(userId, key));
  }

  markInflight(userId: string, key: string): void {
    this.inflight.add(this.id(userId, key));
  }

  clearInflight(userId: string, key: string): void {
    this.inflight.delete(this.id(userId, key));
  }

  /** One JSON line per transfer step: begin, commit, abort, recover, stuck. */
  logStep(step: 'begin' | 'commit' | 'abort' | 'recover' | 'stuck', rec: TransferRecord, extra: Record<string, unknown> = {}): void {
    this.log(JSON.stringify({ evt: `transfer:${step}`, worldId: rec.worldId, user: rec.userId, key: rec.key, direction: rec.direction, slot: rec.satchelSlot, item: rec.stack.itemId, quantity: rec.stack.quantity, ...extra }));
  }

  /** Resolves every prepared row matching the filter that no live transfer of this process owns. */
  async recover(filter?: { worldId?: string; userId?: string }): Promise<{ committed: number; aborted: number }> {
    const rows = (await this.satchels.listPending(filter)).filter((r) => !this.isInflight(r.userId, r.key));
    const saves = new Map<string, Awaited<ReturnType<WorldSaveStore['load']>>>();
    let committed = 0;
    let aborted = 0;
    for (const rec of rows) {
      if (!saves.has(rec.worldId)) saves.set(rec.worldId, await this.saves.load(rec.worldId));
      const save = saves.get(rec.worldId) ?? null;
      const player = save?.players.find((p) => p.userId === rec.userId);
      const applied = player?.transferKeys.includes(rec.key) ?? false;
      const reason = save === null ? 'no_save' : applied ? 'key_present' : 'key_absent';
      const now = Date.now();
      if (applied) {
        await this.satchels.commitTransfer(rec.userId, rec.key, now);
        committed += 1;
      } else {
        await this.satchels.abortTransfer(rec.userId, rec.key, now);
        aborted += 1;
      }
      this.logStep('recover', rec, { action: applied ? 'commit' : 'abort', reason });
    }
    return { committed, aborted };
  }
}
