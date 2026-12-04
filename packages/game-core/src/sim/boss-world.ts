import { CYCLE_SECONDS, clockSeconds, phaseOf } from '../clock';
import { WORLD_GRID } from '../constants';
import type { Vec2 } from '../ids';
import { worldToTile } from '../movement';
import type { BossWorldState, BossWorldView, GuardianRecord, RoamingRecord, SimBoss } from './boss-state';
import { bossView, bossesOf, createSimBoss, randomWalkablePoint, removeBoss, withBoss } from './bosses';
import type { BossContent, BossInfo, SimContent } from './content';
import type { IslandSim, SimEvent } from './state';

/**
 * M14 world-level boss director (02 §20, D1-D10). Pure: guardians in their lairs and their 2-day respawn, the roaming schedule,
 * relic delivery at the Final Gate, the Warden and the final-dock unlock. Times persisted in `BossWorldState` are clock seconds
 * (`clockSeconds(island.clock)`), the same on every island of a world.
 */

const TILE = WORLD_GRID.tileSizeUnits;

/** Where bosses live on one island, from worldgen (absent below generator v3: legacy islands have no lairs and no bosses). */
export interface IslandBossSites {
  /** Centre of the boss_lair footprint (the guardian arena's centre); null when the island has none. */
  lairCenter: Vec2 | null;
  /** The final_gate POI: its id and the interact tile's centre (the Warden arena's centre, D6 option C). Final island only. */
  gate: { poiId: string; point: Vec2 } | null;
  /** Walkable tiles next to water, for the shoreline habitat. */
  shorePoints: readonly Vec2[];
  /** Interact points of ruin POIs (BOSS_RULES.ruinPoiIds), for the ruins habitat. */
  ruinPoints: readonly Vec2[];
}

export interface BossWorldEnv {
  isBlocked: (tx: number, ty: number) => boolean;
  waystones: readonly { position: Vec2 }[];
  bossSites?: IslandBossSites;
}

export interface BossWorldContext {
  content: SimContent;
  random: () => number;
  env: (islandId: string) => BossWorldEnv | undefined;
}

export interface WorldLike {
  islands: Record<string, IslandSim>;
  bosses?: BossWorldState;
}

type Out = { islandId: string; event: SimEvent }[];

/** Clock seconds of the world (every island shares the clock; the first loaded island stands in). */
export function worldClockSeconds(world: WorldLike): number {
  const first = Object.values(world.islands)[0];
  return first ? clockSeconds(first.clock) : 0;
}

/** Guardians defeated at least once in this world (their relic was granted): the final-dock count and the Warden's echo pool. */
export const defeatedGuardianIds = (state: BossWorldState): string[] => state.guardians.filter((g) => g.relicClaimed).map((g) => g.bossId);

/** Relics the gate needs: the guardians of every non-final island, in plan order (D6). */
export function requiredRelicIds(state: BossWorldState, bosses: BossContent): string[] {
  if (state.finalIslandId === null) return [];
  return state.guardians.filter((g) => g.islandId !== state.finalIslandId).map((g) => bosses.boss(g.bossId)?.relicItemId ?? null).filter((id): id is string => id !== null);
}

/** Interval between a roaming boss leaving and its next due time: uniform 1.5-3 days (D10). */
export function rollRoamingInterval(bosses: BossContent, random: () => number): number {
  const { min, max } = bosses.bossRules.roamingIntervalDays;
  return (min + random() * (max - min)) * CYCLE_SECONDS;
}

function setGuardian(state: BossWorldState, rec: GuardianRecord): BossWorldState {
  return { ...state, guardians: state.guardians.map((g) => (g.islandId === rec.islandId ? rec : g)) };
}
function setRoaming(state: BossWorldState, rec: RoamingRecord): BossWorldState {
  return { ...state, roaming: state.roaming.map((r) => (r.islandId === rec.islandId ? rec : r)) };
}

const nextBossIdFor = (sim: IslandSim): { id: string; sim: IslandSim } => ({ id: `${sim.islandId}:boss:${sim.nextSerial}`, sim: { ...sim, nextSerial: sim.nextSerial + 1 } });

/** The client view of the world's boss state (map markers, gate panel). `gateEntityId` is '' until the final island is generated. */
export function bossWorldView(world: WorldLike, ctx: { content: SimContent; env: (islandId: string) => BossWorldEnv | undefined }): BossWorldView | null {
  const state = world.bosses;
  const bosses = ctx.content.bosses;
  if (!state || !bosses) return null;
  const days = bosses.bossRules.guardianRespawnDays;
  const roaming = state.roaming.flatMap((r) => {
    const b = r.activeEntityId ? world.islands[r.islandId]?.bosses?.[r.activeEntityId] : undefined;
    return b ? [{ bossEntityId: b.id, bossId: b.bossId, islandId: r.islandId, center: { ...b.arenaCenter }, radiusUnits: b.arenaRadiusUnits }] : [];
  });
  const finalId = state.finalIslandId;
  return {
    guardians: state.guardians.map((g) => ({ islandId: g.islandId, bossId: g.bossId, alive: g.defeatedAt === null, respawnsAt: g.defeatedAt === null ? null : g.defeatedAt + days * CYCLE_SECONDS, relicClaimed: g.relicClaimed })),
    roaming,
    gate: finalId === null ? null : { islandId: finalId, gateEntityId: ctx.env(finalId)?.bossSites?.gate?.poiId ?? '', requiredRelicIds: requiredRelicIds(state, bosses), deliveredRelicIds: [...state.deliveredRelicIds], open: state.gateOpen },
    wardenDefeated: state.wardenDefeated,
  };
}

/* ------------------------------------------------------------------------------------------------ defeats */

/**
 * Applies the world consequences of this tick's (or command's) `boss:defeated` events: guardian defeat time and first-kill relic flag,
 * roaming boss gone with its next due time rolled, the Warden flag. Returns whether anything changed (the caller emits `world:bosses`).
 */
export function settleBossDefeats<W extends WorldLike>(world: W, events: Out, ctx: BossWorldContext): { world: W; changed: boolean } {
  const bosses = ctx.content.bosses;
  let state = world.bosses;
  if (!state || !bosses) return { world, changed: false };
  let changed = false;
  for (const { islandId, event } of events) {
    if (event.type !== 'boss:defeated' || event.isEcho) continue;
    const island = world.islands[islandId];
    const now = island ? clockSeconds(island.clock) : worldClockSeconds(world);
    if (event.kind === 'guardian') {
      const rec = state.guardians.find((g) => g.islandId === islandId && g.bossId === event.bossId);
      if (rec) {
        state = setGuardian(state, { ...rec, defeatedAt: now, relicClaimed: rec.relicClaimed || event.firstKill });
        changed = true;
      }
    } else if (event.kind === 'roaming') {
      const rec = state.roaming.find((r) => r.islandId === islandId);
      if (rec) {
        state = setRoaming(state, { ...rec, activeEntityId: null, nextDueAt: now + rollRoamingInterval(bosses, ctx.random) });
        changed = true;
      }
    } else if (event.kind === 'final') {
      state = { ...state, wardenDefeated: true };
      changed = true;
    }
  }
  return { world: changed ? { ...world, bosses: state } : world, changed };
}

/* ------------------------------------------------------------------------------------------------ step */

function guardianOn(sim: IslandSim): SimBoss | undefined {
  return Object.values(bossesOf(sim)).find((b) => b.kind === 'guardian' && !b.isEcho);
}
function wardenOn(sim: IslandSim): SimBoss | undefined {
  return Object.values(bossesOf(sim)).find((b) => b.kind === 'final');
}

/** Spawns, respawns, roaming arrivals and departures. Called once per world step after every island stepped. */
export function stepBossWorld<W extends WorldLike>(world0: W, ctx: BossWorldContext, out: Out): W {
  const bosses = ctx.content.bosses;
  if (!world0.bosses || !bosses) return world0;
  let state: BossWorldState = world0.bosses;
  const islands = { ...world0.islands };
  let changed = false;
  const rules = bosses.bossRules;
  for (const [islandId, sim0] of Object.entries(world0.islands)) {
    const env = ctx.env(islandId);
    const sites = env?.bossSites;
    if (!env || !sites) continue;
    let sim = sim0;
    const now = clockSeconds(sim.clock);

    // guardian: respawn two days after its defeat, then stand in its lair
    const rec = state.guardians.find((g) => g.islandId === islandId);
    if (rec && rec.defeatedAt !== null && now >= rec.defeatedAt + rules.guardianRespawnDays * CYCLE_SECONDS) {
      state = setGuardian(state, { ...rec, defeatedAt: null });
      changed = true;
    }
    const live = state.guardians.find((g) => g.islandId === islandId);
    const def = live ? bosses.boss(live.bossId) : undefined;
    if (live && def && live.defeatedAt === null && sites.lairCenter && !guardianOn(sim)) {
      const n = nextBossIdFor(sim);
      sim = n.sim;
      const boss = createSimBoss({ id: n.id, def, position: sites.lairCenter, arenaCenter: sites.lairCenter, relicGrant: live.relicClaimed ? null : def.relicItemId });
      sim = withBoss(sim, boss);
      out.push({ islandId, event: { type: 'boss:spawned', boss: bossView(boss), reason: 'lair' } });
    }

    // the Warden: at the gate once it is open, until defeated (no respawn)
    if (state.finalIslandId === islandId && state.gateOpen && !state.wardenDefeated && sites.gate) {
      const warden = wardenOn(sim);
      const echoPool = defeatedGuardianIds(state);
      if (!warden) {
        const wdef = finalBoss(bosses, state);
        if (wdef) {
          const n = nextBossIdFor(sim);
          sim = n.sim;
          const boss = createSimBoss({ id: n.id, def: wdef, position: wardenSpawnPoint(sim, env.isBlocked, sites.gate.point, wdef.arena.radiusTiles * TILE, ctx.random), arenaCenter: sites.gate.point, extraDrops: [{ itemId: state.wardenWeaponId, quantity: 1 }], echoPool });
          sim = withBoss(sim, boss);
          out.push({ islandId, event: { type: 'boss:spawned', boss: bossView(boss), reason: 'gate' } });
        }
      } else if (warden.echoPool.join() !== echoPool.join()) sim = withBoss(sim, { ...warden, echoPool });
    }

    // roaming: due + a living player on the island + inside its window
    const roam = state.roaming.find((r) => r.islandId === islandId);
    const rdef = roam ? bosses.boss(roam.bossId) : undefined;
    if (roam && rdef?.roaming) {
      const phase = phaseOf(sim.clock);
      const active = roam.activeEntityId ? bossesOf(sim)[roam.activeEntityId] : undefined;
      if (roam.activeEntityId && !active) {
        // gone without a defeat event (removed by a reload): its next due time stands
        state = setRoaming(state, { ...roam, activeEntityId: null });
        changed = true;
      } else if (active) {
        const sawNight = active.sawNight || phase === 'night';
        const departs = rdef.roaming.departs === 'dusk' ? phase === 'dusk' || phase === 'night' : sawNight && (phase === 'dawn' || phase === 'day');
        if (departs) {
          sim = removeBoss(sim, active.id);
          out.push({ islandId, event: { type: 'boss:departed', bossEntityId: active.id, bossId: active.bossId, islandId, reason: rdef.roaming.departs === 'dusk' ? 'dusk' : 'dawn' } });
          state = setRoaming(state, { ...roam, activeEntityId: null, nextDueAt: now + rollRoamingInterval(bosses, ctx.random) });
          changed = true;
        } else if (sawNight !== active.sawNight) sim = withBoss(sim, { ...active, sawNight });
      } else if (now >= roam.nextDueAt && inWindow(rdef, phase) && Object.values(sim.players).some((p) => p.lifeState === 'alive')) {
        const spawned = spawnRoaming(sim, env, sites, rdef, ctx, rules.roamingKeepOutTiles * TILE);
        if (spawned) {
          sim = spawned.sim;
          state = setRoaming(state, { ...roam, activeEntityId: spawned.boss.id });
          changed = true;
          out.push({ islandId, event: { type: 'boss:spawned', boss: bossView(spawned.boss), reason: 'roaming' } });
          out.push({ islandId, event: { type: 'boss:announced', bossEntityId: spawned.boss.id, bossId: spawned.boss.bossId, islandId, position: { ...spawned.boss.position }, radiusUnits: spawned.boss.arenaRadiusUnits } });
        }
      }
    }
    islands[islandId] = sim;
  }
  const next = { ...world0, islands, bosses: state };
  if (changed) {
    const view = bossWorldView(next, ctx);
    const anyIsland = Object.keys(islands)[0];
    if (view && anyIsland) out.push({ islandId: anyIsland, event: { type: 'world:bosses', bosses: view } });
  }
  return next;
}

function finalBoss(bosses: BossContent, _state: BossWorldState): BossInfo | undefined {
  return bosses.boss('ashen_warden');
}

const inWindow = (def: BossInfo, phase: ReturnType<typeof phaseOf>): boolean => {
  const w = def.roaming?.window ?? 'any';
  if (w === 'night') return phase === 'night';
  if (w === 'day') return phase === 'dawn' || phase === 'day';
  return true;
};

/** Keep-out circles: every waystone and every campfire (structure with `camp_anchor`), 20 tiles (D10). */
export function keepOutCircles(sim: IslandSim, env: BossWorldEnv, content: SimContent, radiusUnits: number): { center: Vec2; radiusUnits: number }[] {
  const out = env.waystones.map((w) => ({ center: { ...w.position }, radiusUnits }));
  for (const s of Object.values(sim.structures)) {
    if (!content.structure(s.structureId)?.functions.includes('camp_anchor')) continue;
    out.push({ center: { x: (s.tile.tx + 1) * TILE, y: (s.tile.ty + 1) * TILE }, radiusUnits });
  }
  return out;
}

function spawnRoaming(sim0: IslandSim, env: BossWorldEnv, sites: IslandBossSites, def: BossInfo, ctx: BossWorldContext, keepOutUnits: number): { sim: IslandSim; boss: SimBoss } | null {
  const keepOut = keepOutCircles(sim0, env, ctx.content, keepOutUnits);
  const clear = (p: Vec2): boolean => keepOut.every((k) => Math.hypot(p.x - k.center.x, p.y - k.center.y) >= k.radiusUnits);
  const habitat = def.roaming?.habitat ?? 'any';
  const anchors = habitat === 'shoreline' ? sites.shorePoints : habitat === 'ruins' ? sites.ruinPoints : [];
  let at: Vec2 | null = null;
  const w = sim0.bounds.widthTiles * TILE;
  const h = sim0.bounds.heightTiles * TILE;
  // its habitat first (near a ruin or the shore)...
  for (let i = 0; i < 48 && !at && anchors.length > 0; i += 1) {
    const anchor = anchors[Math.floor(ctx.random() * anchors.length)];
    if (anchor) at = randomWalkablePoint(sim0, env.isBlocked, anchor, 3 * TILE, ctx.random, clear, 4);
  }
  // ...else any walkable point outside the keep-out circles: an island whose generated POIs lack the habitat (eligibility was
  // rolled from the template) still gets its boss, never a stuck schedule
  for (let i = 0; i < 96 && !at; i += 1) {
    const p = { x: ctx.random() * w, y: ctx.random() * h };
    if (!env.isBlocked(worldToTile(p.x), worldToTile(p.y)) && clear(p)) at = p;
  }
  if (!at) return null;
  const n = nextBossIdFor(sim0);
  // out during a night already (spawned in one): a marauder or gloam leaves at the next dawn
  const boss: SimBoss = { ...createSimBoss({ id: n.id, def, position: at, arenaCenter: at, keepOut }), sawNight: phaseOf(sim0.clock) === 'night' };
  return { sim: withBoss(n.sim, boss), boss };
}

/* ------------------------------------------------------------------------------------------------ gate */

export type GateResult = { ok: true; state: BossWorldState; relicItemId: string; opened: boolean } | { ok: false; reason: 'NOT_A_RELIC' | 'RELIC_NOT_REQUIRED' | 'RELIC_ALREADY_DELIVERED' | 'GATE_ALREADY_OPEN' };

/** Rules of one relic delivery (05 §15, D6): the slot must hold a guardian relic the gate still needs. Range and inventory are checked by the caller. */
export function deliverRelic(state: BossWorldState, bosses: BossContent, itemId: string | null, isRelic: (itemId: string) => boolean): GateResult {
  if (state.gateOpen) return { ok: false, reason: 'GATE_ALREADY_OPEN' };
  if (itemId === null || !isRelic(itemId)) return { ok: false, reason: 'NOT_A_RELIC' };
  const required = requiredRelicIds(state, bosses);
  if (!required.includes(itemId)) return { ok: false, reason: 'RELIC_NOT_REQUIRED' };
  if (state.deliveredRelicIds.includes(itemId)) return { ok: false, reason: 'RELIC_ALREADY_DELIVERED' };
  const delivered = [...state.deliveredRelicIds, itemId];
  const opened = required.every((id) => delivered.includes(id));
  return { ok: true, state: { ...state, deliveredRelicIds: delivered, gateOpen: opened }, relicItemId: itemId, opened };
}

/** ASSUMPTION (M14-04): the Warden appears at least this far from every player in its arena. */
export const WARDEN_SPAWN_CLEARANCE_UNITS = 5 * TILE;

/**
 * Where the Warden appears (M14-04): a walkable point inside its arena at least 5 tiles from every living player there; else the
 * sampled walkable point farthest from the nearest such player; else the arena centre (the gate interact tile).
 */
export function wardenSpawnPoint(sim: IslandSim, isBlocked: (tx: number, ty: number) => boolean, center: Vec2, radiusUnits: number, random: () => number): Vec2 {
  const players = Object.values(sim.players).filter((p) => p.lifeState === 'alive' && Math.hypot(p.position.x - center.x, p.position.y - center.y) <= radiusUnits);
  if (players.length === 0) return { ...center };
  const nearest = (p: Vec2): number => Math.min(...players.map((q) => Math.hypot(p.x - q.position.x, p.y - q.position.y)));
  const inside = (p: Vec2): boolean => Math.hypot(p.x - center.x, p.y - center.y) <= radiusUnits - TILE;
  const clear = randomWalkablePoint(sim, isBlocked, center, radiusUnits - TILE, random, (p) => inside(p) && nearest(p) >= WARDEN_SPAWN_CLEARANCE_UNITS, 64);
  if (clear) return clear;
  let best: Vec2 = { ...center };
  let bestD = nearest(center);
  for (let i = 0; i < 64; i += 1) {
    const p = randomWalkablePoint(sim, isBlocked, center, radiusUnits - TILE, random, inside, 1);
    if (p && nearest(p) > bestD) {
      best = p;
      bestD = nearest(p);
    }
  }
  return best;
}
