import { advanceClock, phaseOf } from '../clock';
import { applyDamageToPlayer, dodgeMoveVector } from '../combat';
import { discoverItems, newlyUnlockedRecipes } from '../crafting';
import { respawnDeadEnemies, stepEnemy } from '../enemy-ai';
import { regrowNode, resolveHarvest } from '../harvest';
import { stepPosition } from '../movement';
import { BALANCE } from '../constants';
import type { Vec2 } from '../ids';
import { facingFromVector } from '../movement';
import { healPlayer, tickVitals } from '../vitals';
import { lightAt } from '../structures';
import { hungerMultiplierFor, stepPlayerHazards } from './hazard-rules';
import { skillModifiers } from '../skills';
import type { SimContext } from './commands';
import { respawnedPlayer } from './commands';
import { computeDeathDrop, createDeathCache } from './death';
import { grantMilestone } from './milestones';
import type { IslandSim, SimEvent, SimPlayer } from './state';

/**
 * World step: clock, vitals, gathering, enemies, respawns, timers. Runs on
 * the authoritative side; the client runs it locally until M6.
 */

/** ASSUMPTION: enemies notice players from farther away at night (02 §2 "increased danger"). */
export const NIGHT_DETECT_MULTIPLIER = 1.5;

export interface StepResult {
  sim: IslandSim;
  events: SimEvent[];
}

/** Predicted/authoritative movement for one player. Ignored while gathering or dead; dodge overrides input. */
export function movePlayer(sim: IslandSim, playerId: string, move: Vec2, dt: number, ctx: SimContext): IslandSim {
  const p = sim.players[playerId];
  if (!p || p.lifeState !== 'alive' || p.gather) return sim;
  const dodge = dodgeMoveVector(p, sim.worldSeconds);
  const vec = dodge ?? move;
  const speed = dodge ? BALANCE.movement.speedUnitsPerSecond * Math.hypot(dodge.x, dodge.y) : BALANCE.movement.speedUnitsPerSecond;
  const unit = dodge ? { x: dodge.x / Math.max(1e-6, Math.hypot(dodge.x, dodge.y)), y: dodge.y / Math.max(1e-6, Math.hypot(dodge.x, dodge.y)) } : vec;
  // stepPosition clamps speed to the base; scale dt for bursts so the clamp still applies to input vectors
  const scale = speed / BALANCE.movement.speedUnitsPerSecond;
  const position = stepPosition(p.position, unit, dt * scale, sim.bounds, ctx.isBlocked);
  if (position.x === p.position.x && position.y === p.position.y && !dodge) return sim;
  const facing = dodge ? p.facing : facingFromVector(move, p.facing);
  return { ...sim, players: { ...sim.players, [playerId]: { ...p, position, facing } } };
}

export function stepSim(sim: IslandSim, dt: number, ctx: SimContext): StepResult {
  const events: SimEvent[] = [];
  const now = sim.worldSeconds + dt;
  const phaseBefore = phaseOf(sim.clock);
  const clock = advanceClock(sim.clock, dt);
  const phase = phaseOf(clock);
  let next: IslandSim = { ...sim, worldSeconds: now, clock };
  if (phase !== phaseBefore) events.push({ type: 'clock:phase', phase });

  // players
  for (const id of Object.keys(next.players)) {
    const p0 = next.players[id];
    if (!p0) continue;
    let p = p0;
    if (p.lifeState === 'dead') {
      // a checkpoint on another island is resolved by stepWorld, which can move the player across
      if (p.respawnAt !== null && p.checkpoint.islandId === sim.islandId && now >= p.respawnAt + BALANCE.death.respawnDelaySeconds * 3) {
        // auto-respawn if the player never confirmed (ASSUMPTION: 3x the delay)
        p = respawnedPlayer(p);
        events.push({ type: 'player:respawned', playerId: p.id, position: p.position });
      }
      next = { ...next, players: { ...next.players, [id]: p } };
      continue;
    }
    if (phase === 'dawn' && phaseBefore === 'night') {
      const m = grantMilestone(p, 'first_night_survived', ctx.content);
      p = m.player;
      events.push(...m.events);
    }
    const cold = (ctx.hazards?.coldHungerMultiplier ?? 1) > 1;
    const lit = cold && lightAt(next, ctx.content, p.position) > 0;
    const v = tickVitals(p, dt, now, hungerMultiplierFor(ctx.hazards, p, lit, now));
    if (v.startedStarving) events.push({ type: 'player:starving', playerId: p.id });
    p = { ...p, vitals: v.vitals, starvingSeconds: v.starvingSeconds };
    if (v.starvationDamage > 0 && p.vitals.health <= 0) {
      const d = applyDamageToPlayer({ player: { ...p, vitals: { ...p.vitals, health: 1 }, invulnerableUntil: 0 }, amount: 1, sourceEntityId: null, content: ctx.content, now });
      p = d.player;
      events.push(...d.events);
    }
    // M13 hazards: status expiry, exposure flags, pool ticks and vent bursts (a player already dead this tick takes none)
    if (p.lifeState === 'alive') {
      const h = stepPlayerHazards({ player: p, hazards: ctx.hazards, now, prevNow: sim.worldSeconds, lit });
      p = h.player;
      events.push(...h.events);
      if (h.died) {
        const settled = settleDeath(next, p, now, events, ctx);
        next = settled.next;
        p = settled.p;
      }
    }
    for (const z of next.healingZones) {
      if (now > z.until) continue;
      if (Math.hypot(z.center.x - p.position.x, z.center.y - p.position.y) <= z.radiusUnits) {
        const h = healPlayer(p, z.healthPerSecond * dt);
        p = h.player;
      }
    }
    if (p.gather && now >= p.gather.endsAt) {
      const g = p.gather;
      p = { ...p, gather: null };
      const node = next.nodes[g.nodeEntityId];
      const info = node ? ctx.content.node(node.nodeId) : undefined;
      if (node && info) {
        const character = ctx.content.character(p.characterId);
        const bonusYield = now <= p.quickHarvestUntil + dt && p.quickHarvestUntil > 0 && character?.active.effect.kind === 'quick_harvest' ? character.active.effect.bonusYield : 0;
        const r = resolveHarvest(p.position, node, info, p.inventory, (iid) => ctx.content.item(iid), { nowWorldSeconds: now, random: ctx.random, bonusYield, preserveToolChance: skillModifiers(p, ctx.content).durabilityPreserveChance });
        if (r.ok) {
          const before = p;
          p = discoverItems({ ...p, inventory: r.inventory, quickHarvestUntil: bonusYield > 0 ? 0 : p.quickHarvestUntil }, r.granted.map((s) => s.itemId));
          next = { ...next, nodes: { ...next.nodes, [node.id]: r.node } };
          events.push({ type: 'node:harvested', playerId: p.id, nodeEntityId: node.id, granted: r.granted, depleted: r.node.harvestsRemaining <= 0, node: r.node });
          if (r.toolBroke && r.toolItemId) events.push({ type: 'tool:broke', playerId: p.id, itemId: r.toolItemId });
          for (const u of newlyUnlockedRecipes(ctx.content, before, p)) events.push({ type: 'player:recipe_unlocked', playerId: p.id, recipeId: u.id });
          const m = grantMilestone(p, 'first_gather', ctx.content);
          p = m.player;
          events.push(...m.events);
        } else {
          events.push({ type: 'command:rejected', playerId: p.id, commandId: g.commandId, reason: r.reason });
        }
      }
    }
    next = { ...next, players: { ...next.players, [id]: p } };
  }

  // enemies
  const enemies = { ...next.enemies };
  for (const id of Object.keys(enemies)) {
    const e = enemies[id];
    if (!e) continue;
    const base = ctx.content.enemy(e.enemyId);
    if (!base || e.ai === 'dead') continue;
    const info = phase === 'night' ? { ...base, detectRangeUnits: base.detectRangeUnits * NIGHT_DETECT_MULTIPLIER } : base;
    const r = stepEnemy(e, { info, players: next.players, now, dt, random: ctx.random, isBlocked: ctx.isBlocked, bounds: next.bounds });
    enemies[id] = r.enemy;
    events.push(...r.events);
    for (const hit of r.hits) {
      const target = next.players[hit.playerId];
      if (!target || target.lifeState !== 'alive') continue;
      const d = applyDamageToPlayer({ player: target, amount: hit.amount, sourceEntityId: e.id, content: ctx.content, now });
      let p = d.player;
      events.push(...d.events);
      if (d.died) {
        const settled = settleDeath(next, p, now, events, ctx);
        next = settled.next;
        p = settled.p;
      }
      next = { ...next, players: { ...next.players, [p.id]: p } };
    }
  }
  next = { ...next, enemies };
  const respawned = respawnDeadEnemies({ sim: next, content: ctx.content, now, random: ctx.random, isBlocked: ctx.isBlocked });
  next = respawned.sim;
  events.push(...respawned.events);

  // nodes regrow
  let nodes = next.nodes;
  for (const n of Object.values(next.nodes)) {
    if (n.harvestsRemaining > 0 || n.regrowAtWorldSeconds === null) continue;
    const info = ctx.content.node(n.nodeId);
    if (!info) continue;
    const r = regrowNode(n, info, now);
    if (r !== n) {
      if (nodes === next.nodes) nodes = { ...nodes };
      nodes[n.id] = r;
      events.push({ type: 'node:regrown', nodeEntityId: n.id, node: r });
    }
  }
  next = { ...next, nodes };

  // timers
  const healingZones = next.healingZones.filter((z) => now <= z.until);
  const deathCaches = { ...next.deathCaches };
  for (const c of Object.values(deathCaches)) {
    if (!c.recovered && now <= c.expiresAt) continue;
    delete deathCaches[c.id];
    if (!c.recovered) events.push({ type: 'cache:expired', cacheId: c.id });
  }
  return { sim: { ...next, healingZones, deathCaches }, events };
}

/** A player who just died drops their cache (02 §10); patches the `player:died` event already in `events` with the cache id. */
function settleDeath(next: IslandSim, player: SimPlayer, now: number, events: SimEvent[], ctx: SimContext): { next: IslandSim; p: SimPlayer } {
  let p = player;
  const drop = computeDeathDrop(p.inventory, (iid) => ctx.content.item(iid));
  if (drop.dropped.length === 0) return { next, p };
  const cacheId = `${next.islandId}:cache:${next.nextSerial}`;
  const cache = createDeathCache(cacheId, p, drop.dropped, now);
  p = { ...p, inventory: drop.inventory, deathCacheIds: [...p.deathCacheIds, cacheId] };
  const out = { ...next, nextSerial: next.nextSerial + 1, deathCaches: { ...next.deathCaches, [cacheId]: cache } };
  events.push({ type: 'cache:created', cache });
  const idx = events.findIndex((ev) => ev.type === 'player:died' && ev.playerId === p.id);
  if (idx >= 0) events[idx] = { type: 'player:died', playerId: p.id, cacheId };
  return { next: out, p };
}

export function playerById(sim: IslandSim, id: string): SimPlayer | undefined {
  return sim.players[id];
}
