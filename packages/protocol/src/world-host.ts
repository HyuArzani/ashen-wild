import {
  addPlayer,
  applyWorldCommand,
  FINAL_DOCK_GATE_ENABLED,
  createCommandLedger,
  createIslandSim,
  initialLockedIslandIds,
  unlockIsland,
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
  tilesToUnits,
  type HazardSite,
  type IslandEnv,
  type IslandHazards,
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
  type BossWorldView,
  bossWorldView,
  stepBossWorld,
  worldClockSeconds,
} from '@ashen/game-core';
import { CATALOGUE, CHARACTER_BY_ID, ENEMY_BY_ID, HAZARD_BY_ID, ISLAND_TEMPLATE_BY_ID, ITEM_BY_ID, MILESTONE_BY_ID, RECIPE_BY_ID, RESOURCE_NODE_BY_ID, SKILL_NODE_BY_ID, STRUCTURE_BY_ID, type IslandTemplateId } from '@ashen/game-data';
import { BUILDABLE, LEGACY_ISLAND_PLAN, PASSABLE, TERRAIN_TILES, createRng, generateIsland, rollIslandPlan, type GeneratedIsland, type IslandMetadata, type IslandPlan } from '@ashen/worldgen';
import type { WorldSave } from './save';
import { applyWorldSave, toWorldSave, type SaveMeta } from './sim-save';
import { catalogueBossContent, islandBossSitesFor, rollBossWorld } from './boss-roll';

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
  bosses: catalogueBossContent,
};

/**
 * @deprecated M13: worlds roll their own plan (`rollIslandPlan(seed)`), stored in the save and sent in `welcome.world.islandPlan`.
 * This is only the pre-M13 two-island plan, kept so older client code still compiles; do not use it to look up a template.
 */
export const ISLAND_PLAN: readonly { islandId: string; templateId: IslandTemplateId }[] = LEGACY_ISLAND_PLAN;

export interface HostedIsland {
  generated: GeneratedIsland;
  env: IslandEnv;
}

/** Hazard sites (placed pools and vents) and the island's ambient cold, from worldgen metadata and the catalogue. Empty below generator v3. */
export function islandHazardsFor(metadata: IslandMetadata): IslandHazards {
  if (metadata.generatorVersion < 3) return { sites: [], coldHungerMultiplier: 1 };
  const sites: HazardSite[] = [];
  for (const h of metadata.hazards ?? []) {
    const def = HAZARD_BY_ID[h.hazardId];
    if (def.kind === 'pool') sites.push({ id: h.id, hazardId: h.hazardId, kind: 'pool', center: tileCenter(h.tile.tx, h.tile.ty), radiusUnits: tilesToUnits(h.radiusTiles), damagePerSecond: def.damagePerSecond });
    else if (def.kind === 'vent') sites.push({ id: h.id, hazardId: h.hazardId, kind: 'vent', center: tileCenter(h.tile.tx, h.tile.ty), radiusUnits: tilesToUnits(h.radiusTiles), damage: def.damage, timing: { cycleSeconds: def.cycleSeconds, telegraphSeconds: def.telegraphSeconds, burstSeconds: def.burstSeconds } });
  }
  let coldHungerMultiplier = 1;
  for (const id of ISLAND_TEMPLATE_BY_ID[metadata.templateId].hazardIds) {
    const def = HAZARD_BY_ID[id];
    if (def.kind === 'ambient') coldHungerMultiplier = Math.max(coldHungerMultiplier, def.hungerDrainMultiplier);
  }
  return { sites, coldHungerMultiplier };
}

export function islandEnvFor(generated: GeneratedIsland): IslandEnv {
  const { terrain, metadata } = generated;
  const tileAt = (tx: number, ty: number) => (tx < 0 || ty < 0 || tx >= terrain.widthTiles || ty >= terrain.heightTiles ? 'deep_water' : (TERRAIN_TILES[terrain.tiles[ty * terrain.widthTiles + tx] ?? 0] ?? 'deep_water'));
  const docks = new Set(metadata.dockTiles.map((d) => `${d.tx},${d.ty}`));
  const bossSites = islandBossSitesFor(generated);
  return {
    isBlocked: (tx, ty) => !PASSABLE[tileAt(tx, ty)],
    isBuildable: (tx, ty) => BUILDABLE[tileAt(tx, ty)],
    isDock: (tx, ty) => docks.has(`${tx},${ty}`),
    dockTiles: metadata.dockTiles,
    spawnTile: metadata.spawnTile,
    waystones: metadata.pois
      .filter((p) => p.poiId === 'waystone')
      .map((p) => ({ id: p.id, position: tileCenter(p.interactTile.tx, p.interactTile.ty) })),
    hazards: islandHazardsFor(metadata),
    ...(bossSites ? { bossSites } : {}),
  };
}

export function islandSimFor(generated: GeneratedIsland, content: SimContent): IslandSim {
  const { metadata, resources } = generated;
  return createIslandSim({ islandId: metadata.islandId, widthTiles: metadata.widthTiles, heightTiles: metadata.heightTiles, spawnTile: metadata.spawnTile, resources, enemyZones: metadata.enemyZones }, content);
}

export interface WorldHostOptions {
  seed: number;
  /**
   * Forces the template of island_0 on a NEW world (solo `?island=` and QA: any of the five templates). Ignored when `save` is given,
   * because the save carries its plan. Omit to use the rolled plan as is (Hearth).
   */
  startTemplateId?: IslandTemplateId;
  /** M13: the archipelago plan for a new world; defaults to `rollIslandPlan(seed)`. Ignored when `save` is given. */
  islandPlan?: IslandPlan;
  /** M13: hide the final island's dock until `unlockFinalIsland()`; defaults to game-core FINAL_DOCK_GATE_ENABLED (false until M14). Tests pass true to exercise it. */
  finalDockGate?: boolean;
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
  private readonly plan: IslandPlan;

  constructor(opts: WorldHostOptions) {
    this.seed = opts.seed;
    this.content = opts.content ?? catalogueContent;
    const rng = createRng(opts.seed ^ 0x5eed);
    const planned = opts.save ? opts.save.islandPlan : (opts.islandPlan ?? rollIslandPlan(opts.seed));
    this.plan = planned.map((p, i) => (i === 0 && !opts.save && opts.startTemplateId ? { ...p, templateId: opts.startTemplateId } : { ...p }));
    this.ctx = {
      content: this.content,
      random: opts.random ?? (() => rng.next()),
      ledger: createCommandLedger(),
      env: (islandId) => this.islands.get(islandId)?.env,
      ensureIsland: (world, islandId) => this.ensureIsland(world, islandId),
    };
    const locked = initialLockedIslandIds(this.plan, { gateEnabled: opts.finalDockGate ?? FINAL_DOCK_GATE_ENABLED, alreadyUnlocked: opts.save?.finalDockUnlocked === true });
    const known = this.plan.map((p) => p.islandId).filter((id) => !locked.includes(id));
    if (opts.save) {
      this.world = applyWorldSave({
        save: opts.save,
        content: this.content,
        knownIslandIds: known,
        lockedIslandIds: locked,
        // a saved island regenerates at its own generator version (never below 2: v1 islands have always been upgraded with waystones on load)
        createIsland: (metadata) => this.generate(metadata.islandId, metadata.templateId, Math.max(2, metadata.generatorVersion))?.sim ?? null,
      });
      if (Object.keys(this.world.islands).length === 0) this.world = this.freshWorld(known, locked);
    } else {
      this.world = this.freshWorld(known, locked);
    }
    // M14 (D9): a new world, or one migrated from v4 (`bosses: null`), rolls its boss state from the seed at the current clock
    if (!this.world.bosses) this.world = { ...this.world, bosses: rollBossWorld(this.seed, this.plan, worldClockSeconds(this.world)) };
    this.populate();
    // guardians stand in their lairs from the start (nobody is connected yet, so the spawn events have no audience)
    this.world = stepBossWorld(this.world, this.ctx, []);
  }

  /** M14: the world's boss state for the client (map markers, gate panel); null only for a content without bosses. */
  bossWorld(): BossWorldView | null {
    return bossWorldView(this.world, this.ctx);
  }

  /** The archipelago plan in order; the last entry is the final island when there are 3 or more. */
  get islandPlan(): IslandPlan {
    return this.plan;
  }

  /** Id of the final island, or null for a legacy 2-island world. */
  get finalIslandId(): string | null {
    return this.plan.length >= 3 ? (this.plan[this.plan.length - 1]?.islandId ?? null) : null;
  }

  /** Makes the final island sailable (M14 calls this when the second guardian falls). Returns true when the known list changed, so the room can broadcast `world:known_islands`. */
  unlockFinalIsland(): boolean {
    const id = this.finalIslandId;
    if (id === null) return false;
    const next = unlockIsland(this.world, id);
    if (next === this.world) return false;
    this.world = next;
    return true;
  }

  private freshWorld(known: string[], locked: readonly string[]): WorldSim {
    const first = this.plan[0];
    if (!first) throw new Error('island plan is empty');
    const g = this.generate(first.islandId, first.templateId);
    if (!g) throw new Error(`could not generate ${first.islandId}`);
    return { islands: { [first.islandId]: g.sim }, knownIslandIds: known, lockedIslandIds: locked };
  }

  /** Generates (or returns the cached) island; null when the id is not in the plan or generation fails. */
  private generate(islandId: string, templateId?: IslandTemplateId, generatorVersion?: number): { hosted: HostedIsland; sim: IslandSim } | null {
    const planned = this.plan.find((p) => p.islandId === islandId);
    const template = templateId ?? planned?.templateId;
    if (!template) return null;
    const cached = this.islands.get(islandId);
    if (cached) return { hosted: cached, sim: islandSimFor(cached.generated, this.content) };
    const result = generateIsland({ worldSeed: this.seed, islandId, templateId: template, isFinal: islandId === this.finalIslandId, ...(generatorVersion === undefined ? {} : { generatorVersion }) });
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
    // M14 clock fix: every island shares the world clock. An island first visited mid-session used to start at day 0 (dawn), which
    // put its clock days behind the others and broke clock-second timers (roaming due times, guardian respawns). It now takes the
    // clock and world seconds of an island already loaded.
    const ref = Object.values(world.islands)[0] ?? Object.values(this.world.islands)[0];
    const timed = ref ? { ...g.sim, clock: { ...ref.clock }, worldSeconds: ref.worldSeconds } : g.sim;
    const populated = spawnEnemiesForZones({ sim: timed, content: this.content, random: this.ctx.random, isBlocked: g.hosted.env.isBlocked });
    // M14: its guardian (and an open gate's Warden) stands there before the arrival snapshot is built
    const bosses = world.bosses ?? this.world.bosses;
    const sim = bosses ? (stepBossWorld({ islands: { [islandId]: populated }, bosses }, this.ctx, []).islands[islandId] ?? populated) : populated;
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
    return toWorldSave(this.world, { ...meta, islandPlan: this.plan, metadataFor: (id) => this.metadata(id) }, this.content, previous);
  }
}
