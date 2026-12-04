import type { BossWorldState, DeathCacheSim, IslandSim, MapDiscovery, SimContent, SimPlayer, WorldSim } from '@ashen/game-core';
import { createPlayer } from '@ashen/game-core';
import { BossIdSchema, CATALOGUE_VERSION, ItemIdSchema, MilestoneIdSchema } from '@ashen/game-data';
import { GENERATOR_VERSION, LEGACY_ISLAND_PLAN, type IslandMetadata, type IslandPlan } from '@ashen/worldgen';
import { SAVE_SCHEMA_VERSION, type BossWorldSave, type IslandSave, type PlayerSave, type WorldSave } from './save';

/**
 * Maps between the live world simulation and the persisted format (04 §6).
 * Terrain and enemies are not persisted: terrain regenerates from the seed,
 * enemies respawn from their zones on load (ASSUMPTION for MVP).
 */

export interface SaveMeta {
  worldId: string;
  name: string;
  seed: number;
  hostUserId: string;
  createdAt: number;
  now: number;
  /** Static metadata for every generated island, keyed by island id. */
  metadataFor: (islandId: string) => IslandMetadata | undefined;
  /** Island the party is on. */
  activeIslandId: string;
  /** Fog-of-war discovery per island; falls back to the previous save's. */
  discovery?: MapDiscovery[];
  /** M13: the world's archipelago plan; falls back to the previous save's, then the legacy 2-island plan. */
  islandPlan?: IslandPlan;
}

export function toWorldSave(world: WorldSim, meta: SaveMeta, content: SimContent, previous?: WorldSave): WorldSave {
  const islands: IslandSave[] = [];
  const players: PlayerSave[] = [];
  let nextSerial = previous?.nextEntitySerial ?? 0;
  let camp: WorldSave['activeCamp'] = null;
  for (const sim of Object.values(world.islands)) {
    const metadata = meta.metadataFor(sim.islandId);
    if (!metadata) continue;
    nextSerial = Math.max(nextSerial, sim.nextSerial);
    islands.push({
      metadata,
      tileOverrides: [],
      resourceNodes: Object.values(sim.nodes).filter((n) => {
        const def = content.node(n.nodeId);
        return !def || n.harvestsRemaining !== def.harvests || n.regrowAtWorldSeconds !== null;
      }),
      structures: Object.values(sim.structures),
      deathCaches: Object.values(sim.deathCaches).map((c) => ({
        id: c.id,
        ownerPlayerId: c.ownerPlayerId,
        islandId: sim.islandId,
        position: c.position,
        items: c.items,
        expiresAtWorldSeconds: c.expiresAt,
        recovered: c.recovered,
      })),
      claimedPoiIds: previous?.islands.find((i) => i.metadata.islandId === sim.islandId)?.claimedPoiIds ?? [],
    });
    for (const p of Object.values(sim.players)) players.push(toPlayerSave(p, meta.now));
    const anchor = Object.values(sim.structures).find((s) => content.structure(s.structureId)?.functions.includes('camp_anchor'));
    if (anchor && (!camp || sim.islandId === meta.activeIslandId)) camp = { islandId: sim.islandId, structureEntityId: anchor.id };
  }
  const active = world.islands[meta.activeIslandId] ?? Object.values(world.islands)[0];
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    catalogueVersion: CATALOGUE_VERSION,
    generatorVersion: GENERATOR_VERSION,
    world: { id: meta.worldId, name: meta.name, seed: meta.seed, hostUserId: meta.hostUserId, createdAt: meta.createdAt, updatedAt: meta.now },
    clock: active?.clock ?? { day: 0, secondsIntoCycle: 0 },
    weather: active?.weather ?? 'clear',
    islandPlan: meta.islandPlan ?? previous?.islandPlan ?? LEGACY_ISLAND_PLAN,
    // nothing locked means the final dock is sailable (gate off, legacy world, or M14 unlocked it)
    finalDockUnlocked: world.lockedIslandIds.length === 0,
    // M14: the boss world state (live fight state, roaming entities and finalIslandId are never saved)
    bosses: world.bosses ? toBossWorldSave(world.bosses) : (previous?.bosses ?? null),
    activeIslandId: meta.activeIslandId,
    islands,
    discovery: meta.discovery ?? previous?.discovery ?? [],
    players,
    activeCamp: camp,
    nextEntitySerial: nextSerial,
  };
}

/** `transferKeys` are the room's applied satchel keys for this player (M12); the sim does not know them. */
export function toPlayerSave(p: SimPlayer, now: number, transferKeys: readonly string[] = []): PlayerSave {
  return {
    userId: p.userId,
    state: {
      id: p.id,
      userId: p.userId,
      characterId: p.characterId,
      displayName: p.displayName,
      islandId: p.islandId,
      position: p.position,
      facing: p.facing,
      vitals: p.vitals,
      lifeState: p.lifeState === 'respawning' ? 'dead' : p.lifeState,
      inventory: p.inventory,
      equipment: p.equipment,
      unlockedRecipeIds: p.unlockedRecipeIds,
      unlockedSkillIds: p.unlockedSkillIds,
      skillPoints: p.skillPoints,
      respawnPoint: p.respawnPoint,
      checkpoint: p.checkpoint,
      deathCacheIds: p.deathCacheIds,
    },
    milestoneIds: p.milestoneIds.filter((m) => MilestoneIdSchema.safeParse(m).success) as PlayerSave['milestoneIds'],
    discoveredItemIds: p.discoveredItemIds,
    discoveredPoiIds: p.discoveredPoiIds,
    transferKeys: [...transferKeys],
    lastSeenAt: now,
  };
}

/** Rebuilds a SimPlayer from a save on top of a freshly created one (so new sim fields get defaults). */
export function fromPlayerSave(fresh: SimPlayer, ps: PlayerSave): SimPlayer {
  return {
    ...fresh,
    ...ps.state,
    lifeState: ps.state.lifeState === 'dead' ? 'alive' : ps.state.lifeState,
    position: ps.state.lifeState === 'dead' ? { ...ps.state.respawnPoint.position } : ps.state.position,
    milestoneIds: ps.milestoneIds,
    discoveredItemIds: ps.discoveredItemIds,
    discoveredPoiIds: ps.discoveredPoiIds,
  };
}

/** Applies a saved island onto a freshly created sim for the same island (players are added separately). */
export function applyIslandSave(fresh: IslandSim, island: IslandSave, clock: WorldSave['clock'], weather: WorldSave['weather']): IslandSim {
  const worldSeconds = clock.secondsIntoCycle;
  const nodes = { ...fresh.nodes };
  for (const n of island.resourceNodes) {
    if (!(n.id in nodes)) continue;
    nodes[n.id] = { ...n, regrowAtWorldSeconds: n.regrowAtWorldSeconds === null ? null : Math.max(worldSeconds, n.regrowAtWorldSeconds) };
  }
  const structures = Object.fromEntries(island.structures.map((s) => [s.id, s]));
  const deathCaches: Record<string, DeathCacheSim> = Object.fromEntries(
    island.deathCaches.filter((c) => !c.recovered).map((c) => [c.id, { id: c.id, ownerPlayerId: c.ownerPlayerId, position: c.position, items: c.items, expiresAt: Math.max(worldSeconds + 1, c.expiresAtWorldSeconds), recovered: c.recovered }]),
  );
  let nextSerial = fresh.nextSerial;
  for (const id of [...Object.keys(structures), ...Object.keys(deathCaches)]) {
    const serial = Number(id.split(':').pop());
    if (Number.isFinite(serial)) nextSerial = Math.max(nextSerial, serial + 1);
  }
  return { ...fresh, worldSeconds, clock, weather, nodes, structures, deathCaches, nextSerial };
}

export interface ApplyWorldSaveArgs {
  save: WorldSave;
  content: SimContent;
  /** Creates a fresh sim for a saved island (generation from its metadata). Null when it cannot be rebuilt. */
  createIsland: (metadata: IslandMetadata) => IslandSim | null;
  /** Every island of the plan except those in `lockedIslandIds`. */
  knownIslandIds: readonly string[];
  /** M13: plan islands that are not sailable yet. An island that already exists in the save was visited, so it is never locked. */
  lockedIslandIds?: readonly string[];
}

/** Rebuilds a WorldSim from a save. Players land on their saved island, or the active island if that is missing. */
export function applyWorldSave(args: ApplyWorldSaveArgs): WorldSim {
  const { save, content, createIsland } = args;
  const islands: Record<string, IslandSim> = {};
  for (const island of save.islands) {
    const fresh = createIsland(island.metadata);
    if (!fresh) continue;
    islands[island.metadata.islandId] = applyIslandSave(fresh, island, save.clock, save.weather);
  }
  const fallback = islands[save.activeIslandId] ?? Object.values(islands)[0];
  for (const ps of save.players) {
    const target = islands[ps.state.islandId] ?? fallback;
    if (!target) continue;
    const base = createPlayer(target, { id: ps.state.id, userId: ps.userId, characterId: ps.state.characterId, displayName: ps.state.displayName }, content);
    const restored = fromPlayerSave(base, ps);
    islands[target.islandId] = { ...target, players: { ...target.players, [restored.id]: { ...restored, islandId: target.islandId } } };
  }
  const locked = (args.lockedIslandIds ?? []).filter((id) => !(id in islands));
  const known = args.knownIslandIds.filter((id) => !locked.includes(id));
  for (const id of Object.keys(islands)) if (!known.includes(id)) known.push(id);
  const finalIslandId = save.islandPlan.length >= 3 ? (save.islandPlan[save.islandPlan.length - 1]?.islandId ?? null) : null;
  return { islands, knownIslandIds: known, lockedIslandIds: locked, ...(save.bosses ? { bosses: fromBossWorldSave(save.bosses, finalIslandId) } : {}) };
}

/** M14 (D9): the persisted part of the boss world state. Ids the catalogue no longer knows are dropped rather than failing the save. */
export function toBossWorldSave(state: BossWorldState): BossWorldSave {
  const guardians: BossWorldSave['guardians'] = [];
  for (const g of state.guardians) {
    const bossId = BossIdSchema.safeParse(g.bossId);
    if (bossId.success) guardians.push({ islandId: g.islandId, bossId: bossId.data, defeatedAt: g.defeatedAt, relicClaimed: g.relicClaimed });
  }
  const roaming: BossWorldSave['roaming'] = [];
  for (const r of state.roaming) {
    const bossId = BossIdSchema.safeParse(r.bossId);
    if (bossId.success) roaming.push({ islandId: r.islandId, bossId: bossId.data, nextDueAt: r.nextDueAt });
  }
  const delivered: BossWorldSave['deliveredRelicIds'] = [];
  for (const id of state.deliveredRelicIds) {
    const item = ItemIdSchema.safeParse(id);
    if (item.success) delivered.push(item.data);
  }
  const weapon = ItemIdSchema.safeParse(state.wardenWeaponId);
  return { guardians, roaming, deliveredRelicIds: delivered, gateOpen: state.gateOpen, wardenDefeated: state.wardenDefeated, wardenWeaponId: weapon.success ? weapon.data : 'ash_brand' };
}

/** M14 (D9): back to live state. Every guardian not defeated is alive at full health (spawned by the director); no roaming boss is out. */
export function fromBossWorldSave(save: BossWorldSave, finalIslandId: string | null): BossWorldState {
  return {
    guardians: save.guardians.map((g) => ({ ...g })),
    roaming: save.roaming.map((r) => ({ ...r, activeEntityId: null })),
    deliveredRelicIds: [...save.deliveredRelicIds],
    gateOpen: save.gateOpen,
    wardenDefeated: save.wardenDefeated,
    wardenWeaponId: save.wardenWeaponId,
    finalIslandId,
  };
}
