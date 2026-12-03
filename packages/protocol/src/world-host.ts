import {
  addPlayer,
  applyWorldCommand,
  createCommandLedger,
  createIslandSim,
  createPlayer,
  findPlayerIsland,
  islandContext,
  movePlayer,
  spawnEnemiesForZones,
  stepWorld,
  resolveCheckpoint,
  respawnedPlayer,
  withCheckpoint,
  tileCenter,
  type IslandEnv,
  type IslandSim,
  type NewPlayerInput,
  type SimContent,
  type SimEvent,
  type SimPlayer,
  type Vec2,
  type WorldApplyResult,
  type WorldCommandEnvelope,
  type WorldContext,
  type WorldSim,
} from '@ashen/game-core';
import { CATALOGUE, CHARACTER_BY_ID, ENEMY_BY_ID, ITEM_BY_ID, MILESTONE_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, SKILL_NODE_BY_ID, STRUCTURE_BY_ID, type IslandTemplateId } from '@ashen/game-data';
import { BUILDABLE, PASSABLE, TERRAIN_TILES, createRng, generateIsland, type GeneratedIsland, type IslandMetadata } from '@ashen/worldgen';
import type { WorldSave } from './save';
import { applyWorldSave, toWorldSave, type SaveMeta } from './sim-save';

/**
 * Hosts one world: generates islands on demand, owns the WorldSim and the
 * rule context, and maps to/from saves. The browser's single-player mode and
 * the authoritative server both drive the same host, so outcomes cannot
 * diverge between them (04 §4).
 */

const has = <T extends object>(table: T, id: string): id is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(table, id);

/** The static catalogue seen through the structural SimContent contract. */
export const catalogueContent: SimContent = {
  item: (id) => (has(ITEM_BY_ID, id) ? ITEM_BY_ID[id] : undefined),
  node: (id) => (has(RESOURCE_NODE_BY_ID, id) ? RESOURCE_NODE_BY_ID[id] : undefined),
  recipe: (id) => (has(RECIPE_BY_ID, id) ? RECIPE_BY_ID[id] : undefined),
  recipes: () => CATALOGUE.recipes,
  structure: (id) => (has(STRUCTURE_BY_ID, id) ? STRUCTURE_BY_ID[id] : undefined),
  enemy: (id) => (has(ENEMY_BY_ID, id) ? ENEMY_BY_ID[id] : undefined),
  character: (id) => (has(CHARACTER_BY_ID, id) ? CHARACTER_BY_ID[id] : undefined),
  milestone: (id) => (has(MILESTONE_BY_ID, id) ? MILESTONE_BY_ID[id] : undefined),
  skill: (id) => (has(SKILL_NODE_BY_ID, id) ? SKILL_NODE_BY_ID[id] : undefined),
};

/** MVP island plan (02 §Islands): the starter island and one Greenveil-like second island. */
export const ISLAND_PLAN: readonly { islandId: string; templateId: IslandTemplateId }[] = [
  { islandId: 'island_0', templateId: 'hearth_isle' },
  { islandId: 'island_1', templateId: 'greenveil_isle' },
];

export interface HostedIsland {
  generated: GeneratedIsland;
  env: IslandEnv;
}

export function islandEnvFor(generated: GeneratedIsland): IslandEnv {
  const { terrain, metadata } = generated;
  const tileAt = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= terrain.widthTiles || ty >= terrain.heightTiles ? 'deep_water' : (TERRAIN_TILES[terrain.tiles[ty * terrain.widthTiles + tx] ?? 0] ?? 'deep_water'));
  const docks = new Set(metadata.dockTiles.map((d) => `${d.tx},${d.ty}`));
  return {
    isBlocked: (tx, ty) => !PASSABLE[tileAt(tx, ty)],
    isBuildable: (tx, ty) => BUILDABLE[tileAt(tx, ty)],
    isDock: (tx, ty) => docks.has(`${tx},${ty}`),
    dockTiles: metadata.dockTiles,
    spawnTile: metadata.spawnTile,
    waystones: metadata.pois
      .filter((p) => p.poiId === 'waystone')
      .map((p) => ({ id: p.id, position: tileCenter(p.interactTile.tx, p.interactTile.ty) })),
  };
}

export function islandSimFor(generated: GeneratedIsland, content: SimContent): IslandSim {
  const { metadata, resources } = generated;
  return createIslandSim({ islandId: metadata.islandId, widthTiles: metadata.widthTiles, heightTiles: metadata.heightTiles, spawnTile: metadata.spawnTile, resources, enemyZones: metadata.enemyZones }, content);
}

export interface WorldHostOptions {
  seed: number;
  /** Template of island_0; the rest follow ISLAND_PLAN. */
  startTemplateId: IslandTemplateId;
  content?: SimContent;
  save?: WorldSave | null;
  random?: () => number;
}

export class WorldHost {
  readonly seed: number;
  readonly content: SimContent;
  readonly ctx: WorldContext;
  readonly islands = new Map<string, HostedIsland>();
  world: WorldSim;
  private readonly plan: { islandId: string; templateId: IslandTemplateId }[];

  constructor(opts: WorldHostOptions) {
    this.seed = opts.seed;
    this.content = opts.content ?? catalogueContent;
    const rng = createRng(opts.seed ^ 0x5eed);
    this.plan = ISLAND_PLAN.map((p, i) => (i === 0 ? { ...p, templateId: opts.startTemplateId } : p));
    this.ctx = {
      content: this.content,
      random: opts.random ?? (() => rng.next()),
      ledger: createCommandLedger(),
      env: (islandId) => this.islands.get(islandId)?.env,
      ensureIsland: (world, islandId) => this.ensureIsland(world, islandId),
    };
    const known = this.plan.map((p) => p.islandId);
    if (opts.save) {
      this.world = applyWorldSave({
        save: opts.save,
        content: this.content,
        knownIslandIds: known,
        createIsland: (metadata) => this.generate(metadata.islandId, metadata.templateId)?.sim ?? null,
      });
      if (Object.keys(this.world.islands).length === 0) this.world = this.freshWorld(known);
    } else {
      this.world = this.freshWorld(known);
    }
    this.populate();
  }

  private freshWorld(known: string[]): WorldSim {
    const first = this.plan[0];
    if (!first) throw new Error('island plan is empty');
    const g = this.generate(first.islandId, first.templateId);
    if (!g) throw new Error(`could not generate ${first.islandId}`);
    return { islands: { [first.islandId]: g.sim }, knownIslandIds: known };
  }

  /** Generates (or returns the cached) island; null when the id is not in the plan or generation fails. */
  private generate(islandId: string, templateId?: IslandTemplateId): { hosted: HostedIsland; sim: IslandSim } | null {
    const planned = this.plan.find((p) => p.islandId === islandId);
    const template = templateId ?? planned?.templateId;
    if (!template) return null;
    const cached = this.islands.get(islandId);
    if (cached) return { hosted: cached, sim: islandSimFor(cached.generated, this.content) };
    const result = generateIsland({ worldSeed: this.seed, islandId, templateId: template });
    if (!result.ok) return null;
    const hosted: HostedIsland = { generated: result.island, env: islandEnvFor(result.island) };
    this.islands.set(islandId, hosted);
    return { hosted, sim: islandSimFor(result.island, this.content) };
  }

  private ensureIsland(world: WorldSim, islandId: string): IslandSim | null {
    const existing = world.islands[islandId];
    if (existing) return existing;
    const g = this.generate(islandId);
    if (!g) return null;
    const sim = spawnEnemiesForZones({ sim: g.sim, content: this.content, random: this.ctx.random, isBlocked: g.hosted.env.isBlocked });
    // ensureIsland is called inside a pure command; the caller receives the new world via the result
    this.world = { ...this.world, islands: { ...this.world.islands, [islandId]: sim } };
    return sim;
  }

  /** Fills enemy zones on every loaded island (idempotent). */
  private populate(): void {
    const islands = { ...this.world.islands };
    for (const [id, sim] of Object.entries(islands)) {
      const env = this.ctx.env(id);
      if (env) islands[id] = spawnEnemiesForZones({ sim, content: this.content, random: this.ctx.random, isBlocked: env.isBlocked });
    }
    this.world = { ...this.world, islands };
  }

  generated(islandId: string): GeneratedIsland | undefined {
    return this.islands.get(islandId)?.generated;
  }

  metadata(islandId: string): IslandMetadata | undefined {
    return this.islands.get(islandId)?.generated.metadata;
  }

  island(islandId: string): IslandSim | undefined {
    return this.world.islands[islandId];
  }

  playerIsland(playerId: string): string | null {
    return findPlayerIsland(this.world, playerId);
  }

  player(playerId: string): SimPlayer | undefined {
    const id = this.playerIsland(playerId);
    return id ? this.world.islands[id]?.players[playerId] : undefined;
  }

  /** Adds a player on the given island (default: the first island) unless they already exist somewhere. */
  addPlayer(input: NewPlayerInput, islandId?: string): SimPlayer {
    const existing = this.player(input.id);
    if (existing) return existing;
    const target = islandId ?? this.plan[0]?.islandId ?? '';
    let sim = this.world.islands[target] ?? this.ensureIsland(this.world, target);
    if (!sim) throw new Error(`unknown island ${target}`);
    const player = createPlayer(sim, input, this.content);
    sim = addPlayer(sim, player);
    this.world = { ...this.world, islands: { ...this.world.islands, [target]: sim } };
    return player;
  }

  removePlayer(playerId: string): SimPlayer | undefined {
    const id = this.playerIsland(playerId);
    const sim = id ? this.world.islands[id] : undefined;
    if (!id || !sim) return undefined;
    const players = { ...sim.players };
    const removed = players[playerId];
    delete players[playerId];
    this.world = { ...this.world, islands: { ...this.world.islands, [id]: { ...sim, players } } };
    return removed;
  }

  /** Re-inserts a previously removed player (reconnect after the grace period expired, or a saved player). */
  /**
   * Re-inserts a parked player (grace expired, left, or loaded from a save). They stand at their checkpoint, never at the
   * saved position; a missing checkpoint entity falls back to that island's spawn and the stored checkpoint is rewritten.
   * Inventory, equipment, skills and vitals are untouched (a player parked while dead comes back alive and healthy).
   */
  restorePlayer(player: SimPlayer): void {
    const first = this.plan[0]?.islandId ?? '';
    const wanted = player.checkpoint.islandId;
    const target = this.world.islands[wanted] ?? this.ensureIsland(this.world, wanted);
    const sim = target ?? this.world.islands[first] ?? this.ensureIsland(this.world, first);
    if (!sim) throw new Error('no island to restore the player onto');
    const resolved = resolveCheckpoint(sim, { ...player.checkpoint, islandId: sim.islandId }, this.ctx.env(sim.islandId)?.waystones ?? [], this.content);
    const placed = withCheckpoint({ ...player, islandId: sim.islandId, position: { ...resolved.position }, gather: null }, resolved);
    const restored = placed.lifeState === 'alive' ? placed : respawnedPlayer(placed);
    this.world = { ...this.world, islands: { ...this.world.islands, [sim.islandId]: addPlayer(sim, restored) } };
  }

  move(playerId: string, move: Vec2, dt: number): void {
    const id = this.playerIsland(playerId);
    const sim = id ? this.world.islands[id] : undefined;
    const ctx = id ? islandContext(this.ctx, id) : null;
    if (!id || !sim || !ctx) return;
    const next = movePlayer(sim, playerId, move, dt, ctx);
    if (next !== sim) this.world = { ...this.world, islands: { ...this.world.islands, [id]: next } };
  }

  apply(env: WorldCommandEnvelope): WorldApplyResult {
    const r = applyWorldCommand(this.world, env, this.ctx);
    this.world = r.world;
    return r;
  }

  step(dt: number): { islandId: string; event: SimEvent }[] {
    const r = stepWorld(this.world, dt, this.ctx);
    this.world = r.world;
    return r.events;
  }

  toSave(meta: Omit<SaveMeta, 'metadataFor'>, previous?: WorldSave): WorldSave {
    return toWorldSave(this.world, { ...meta, metadataFor: (id) => this.metadata(id) }, this.content, previous);
  }
}
