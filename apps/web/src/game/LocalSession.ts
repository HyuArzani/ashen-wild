import { STRUCTURE_INTERACT_RANGE, availableRecipes, stationsInReach, type BossView, type BossWorldView, type BossZoneView, type GateCommand, type IslandSim, type MapDiscovery, type RecipeAvailability, type SimEvent, type SimPlayer, type Vec2, type WorldCommand } from '@ashen/game-core';
import type { CharacterId, IslandTemplateId } from '@ashen/game-data';
import { ISLAND_TEMPLATE_BY_ID } from '@ashen/game-data';
import { WorldHost, catalogueContent, toBossView, toBossZoneView, type WorldSave } from '@ashen/protocol';
import type { GeneratedIsland, IslandPlan } from '@ashen/worldgen';
import { loadWorld, storeWorld, worldKey } from '../lib/saveStore';
import type { GameRuntime } from './runtime';
import type { GameSession } from './session';

/**
 * Single-player session: the same WorldHost the server runs, driven by this
 * tab, with IndexedDB saves (04 §6). Nothing here decides outcomes.
 */
export const LOCAL_PLAYER_ID = 'local';

export interface LocalSessionOptions {
  seed: number;
  templateId: IslandTemplateId;
  characterId: CharacterId;
  displayName: string;
  save: WorldSave | null;
  saveKey: string;
  runtime: GameRuntime;
}

export class LocalSession implements GameSession {
  readonly kind = 'local' as const;
  readonly playerId = LOCAL_PLAYER_ID;
  readonly seed: number;
  readonly host: WorldHost;
  private readonly saveKey: string;
  private readonly runtime: GameRuntime;
  private readonly meta: { worldId: string; name: string; seed: number; createdAt: number };
  private previous: WorldSave | null;
  private readonly discoveries = new Map<string, MapDiscovery>();
  private sequence = 0;
  private saving = false;
  private disposed = false;

  static async load(opts: { seed: number; templateId: IslandTemplateId; characterId: CharacterId; displayName: string; fresh: boolean; runtime: GameRuntime }): Promise<LocalSession> {
    const saveKey = worldKey(opts.seed, opts.templateId);
    let save: WorldSave | null = null;
    if (!opts.fresh) {
      const r = await loadWorld(saveKey);
      if (r.ok) save = r.save;
      else if (r.error) opts.runtime.toast(`Save could not be read (${r.error}); starting fresh.`, 'warn');
    }
    return new LocalSession({ ...opts, save, saveKey });
  }

  constructor(opts: LocalSessionOptions) {
    this.runtime = opts.runtime;
    this.seed = opts.seed;
    this.saveKey = opts.saveKey;
    this.previous = opts.save;
    this.host = new WorldHost({ seed: opts.seed, startTemplateId: opts.templateId, save: opts.save });
    for (const d of opts.save?.discovery ?? []) this.discoveries.set(d.islandId, d);
    this.meta = {
      worldId: opts.save?.world.id ?? `world_${opts.seed.toString(36)}`,
      name: opts.save?.world.name ?? ISLAND_TEMPLATE_BY_ID[opts.templateId].name,
      seed: opts.seed,
      createdAt: opts.save?.world.createdAt ?? Date.now(),
    };
    if (!this.host.player(LOCAL_PLAYER_ID)) this.host.addPlayer({ id: LOCAL_PLAYER_ID, userId: 'local-user', characterId: opts.characterId, displayName: opts.displayName });
    this.runtime.connection.set((c) => ({ ...c, mode: 'local', status: 'offline', joinCode: null, pingMs: null, pending: 0, message: null }));
  }

  get islandId(): string {
    return this.host.playerIsland(LOCAL_PLAYER_ID) ?? this.host.world.knownIslandIds[0] ?? 'island_0';
  }

  get island(): IslandSim {
    const sim = this.host.island(this.islandId);
    if (!sim) throw new Error(`island ${this.islandId} not loaded`);
    return sim;
  }

  get player(): SimPlayer {
    const p = this.host.player(LOCAL_PLAYER_ID);
    if (!p) throw new Error('local player missing');
    return p;
  }

  get generated(): GeneratedIsland {
    const g = this.host.generated(this.islandId);
    if (!g) throw new Error(`island ${this.islandId} not generated`);
    return g;
  }

  get env(): GameSession['env'] {
    const env = this.host.ctx.env(this.islandId);
    if (!env) throw new Error(`island ${this.islandId} has no environment`);
    return env;
  }

  get bosses(): readonly BossView[] {
    return Object.values(this.island.bosses ?? {}).map(toBossView);
  }

  get bossZones(): readonly BossZoneView[] {
    return (this.island.bossZones ?? []).map(toBossZoneView);
  }

  /** A solo tab has no world-wide boss feed; the scene falls back to what the island itself shows. */
  readonly bossWorld: BossWorldView | null = null;

  get knownIslandIds(): readonly string[] {
    return this.host.world.knownIslandIds;
  }

  get islandPlan(): IslandPlan {
    return this.host.islandPlan;
  }

  get finalIslandId(): string | null {
    return this.host.finalIslandId;
  }

  move(move: Vec2, dt: number): void {
    this.host.move(LOCAL_PLAYER_ID, move, dt);
  }

  step(dt: number): SimEvent[] {
    const id = this.islandId;
    return this.host.step(dt).filter((e) => e.islandId === id).map((e) => e.event);
  }

  apply(command: WorldCommand | GateCommand): { accepted: boolean; reason: string | null; events: SimEvent[] } {
    this.sequence += 1;
    const commandId = `local-${this.sequence}-${Math.floor(Math.random() * 1e9).toString(36)}`;
    if (command.type === 'island:travel') void this.save(); // scenario 11: source island is saved before the transition
    const r = this.host.apply({ commandId, playerId: LOCAL_PLAYER_ID, command });
    return { accepted: r.accepted, reason: r.reason, events: r.events };
  }

  stations(): Set<string> {
    return stationsInReach(this.island, catalogueContent, this.player.position, STRUCTURE_INTERACT_RANGE);
  }

  recipes(): RecipeAvailability[] {
    return availableRecipes(catalogueContent, this.player, this.stations());
  }

  getDiscovery(islandId: string): MapDiscovery | undefined {
    return this.discoveries.get(islandId);
  }

  setDiscovery(islandId: string, discovery: MapDiscovery): void {
    this.discoveries.set(islandId, discovery);
  }

  async save(): Promise<void> {
    if (this.saving || this.disposed) return;
    this.saving = true;
    try {
      const save = this.host.toSave({ worldId: this.meta.worldId, name: this.meta.name, seed: this.meta.seed, hostUserId: 'local-user', createdAt: this.meta.createdAt, now: Date.now(), activeIslandId: this.islandId, discovery: [...this.discoveries.values()] }, this.previous ?? undefined);
      const ok = await storeWorld(this.saveKey, save);
      if (ok) this.previous = save;
      else this.runtime.toast('Autosave failed (storage unavailable)', 'warn');
    } finally {
      this.saving = false;
    }
  }

  dispose(): void {
    void this.save();
    this.disposed = true;
  }
}
