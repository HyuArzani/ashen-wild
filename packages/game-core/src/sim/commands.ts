import { applyDamageToPlayer, resolveDodge, resolvePlayerAttack } from '../combat';
import { craft, discoverItems, newlyUnlockedRecipes } from '../crafting';
import { checkHarvest } from '../harvest';
import { addItems, moveItem } from '../inventory';
import type { CommandLedger } from '../ledger';
import type { MoveTarget } from '../inventory';
import type { Vec2 } from '../ids';
import { tileCenter } from '../movement';
import type { Facing, Rotation } from '../state';
import type { TileCoord } from '../ids';
import { footprintCenter, footprintTiles, moveBetweenPlayerAndStorage, placeStructure, stationsInReach } from '../structures';
import { eatItem } from '../vitals';
import { skillModifiers, unlockSkill } from '../skills';
import { BALANCE } from '../constants';
import type { SimContent } from './content';
import type { IslandHazards } from './hazard-rules';
import { grantMilestone } from './milestones';
import { CHECKPOINT_ACTIVATION_RANGE_UNITS, withCheckpoint, type WaystoneSite } from './checkpoint';
import type { IslandSim, SimEvent, SimPlayer, SimRejectReason } from './state';
import { bossesInSwing, damageBoss, playerMeleeDamage, zoneBlocker } from './bosses';

/**
 * Command application: the authoritative entry point for every player
 * intent (04 §4). Validation lives here and in the rule modules; the
 * client only predicts movement.
 */

export type StorageRef = { kind: 'inventory'; slot: number } | { kind: 'storage'; slot: number };

export type SimCommand =
  | { type: 'player:interact'; targetEntityId: string }
  | { type: 'player:cancel_gather' }
  | { type: 'player:attack'; facing: Facing }
  | { type: 'player:dodge'; direction: Vec2 }
  | { type: 'player:use_ability' }
  | { type: 'player:use_item'; hotbarSlot: number }
  | { type: 'inventory:move_item'; from: MoveTarget; to: MoveTarget; quantity: number | null }
  | { type: 'storage:move_item'; structureEntityId: string; from: StorageRef; to: StorageRef }
  | { type: 'craft:request'; recipeId: string }
  | { type: 'structure:place'; structureId: string; tile: TileCoord; rotation: Rotation }
  | { type: 'player:respawn' }
  | { type: 'checkpoint:activate'; entityId: string }
  | { type: 'skill:unlock'; skillNodeId: string };

export interface SimCommandEnvelope {
  commandId: string;
  playerId: string;
  command: SimCommand;
}

export interface SimContext {
  content: SimContent;
  random: () => number;
  isBlocked: (tx: number, ty: number) => boolean;
  isBuildable: (tx: number, ty: number) => boolean;
  /** Shoreline tiles where a raft dock may be placed. */
  isDock: (tx: number, ty: number) => boolean;
  /** Waystone POIs on this island (from worldgen). Absent in tests that have none. */
  waystones?: readonly WaystoneSite[];
  /** Hazard sites and ambient cold of this island (M13, from worldgen). Absent = none. */
  hazards?: IslandHazards;
  ledger: CommandLedger;
}

export interface ApplyResult {
  sim: IslandSim;
  events: SimEvent[];
  accepted: boolean;
  reason: SimRejectReason | null;
}

/** ASSUMPTION: how far a player may reach a structure or cache to interact. */
export const STRUCTURE_INTERACT_RANGE = BALANCE.interaction.rangeUnits * 1.5;
/** ASSUMPTION: max distance from player to a structure footprint centre when placing. */
export const PLACEMENT_RANGE_UNITS = 96;

const MUTATING: ReadonlySet<SimCommand['type']> = new Set(['player:interact', 'player:use_item', 'inventory:move_item', 'storage:move_item', 'craft:request', 'structure:place', 'skill:unlock', 'checkpoint:activate']);

function reject(sim: IslandSim, env: SimCommandEnvelope, reason: SimRejectReason): ApplyResult {
  return { sim, events: [{ type: 'command:rejected', playerId: env.playerId, commandId: env.commandId, reason }], accepted: false, reason };
}

function withPlayer(sim: IslandSim, player: SimPlayer): IslandSim {
  return { ...sim, players: { ...sim.players, [player.id]: player } };
}

export function applyCommand(sim: IslandSim, env: SimCommandEnvelope, ctx: SimContext): ApplyResult {
  const player = sim.players[env.playerId];
  if (!player) return reject(sim, env, 'INVALID_TARGET');
  if (MUTATING.has(env.command.type)) {
    if (ctx.ledger.has(env.commandId)) return reject(sim, env, 'DUPLICATE_COMMAND');
    ctx.ledger.remember(env.commandId);
  }
  const now = sim.worldSeconds;
  const cmd = env.command;
  if (cmd.type !== 'player:respawn' && player.lifeState !== 'alive') return reject(sim, env, 'NOT_ALIVE');

  switch (cmd.type) {
    case 'player:interact':
      return interact(sim, env, player, cmd.targetEntityId, ctx);
    case 'player:cancel_gather':
      return { sim: withPlayer(sim, { ...player, gather: null }), events: [], accepted: true, reason: null };
    case 'player:attack': {
      const r = resolvePlayerAttack({ player: { ...player, facing: cmd.facing }, enemies: sim.enemies, content: ctx.content, now, random: ctx.random });
      if (!r.ok) return reject(sim, env, r.reason);
      let next: IslandSim = { ...sim, players: { ...sim.players, [player.id]: r.player }, enemies: r.enemies };
      const events = [...r.events];
      let p = r.player;
      for (const e of r.events) {
        if (e.type === 'enemy:died') {
          const m = grantMilestone(p, 'first_enemy_defeated', ctx.content);
          p = m.player;
          events.push(...m.events);
          // drops land in a ground cache the killer (or anyone) can recover (02 §10 drops)
          if (e.drops.length > 0) {
            const cacheId = `${next.islandId}:loot:${next.nextSerial}`;
            const cache = { id: cacheId, ownerPlayerId: p.id, position: { ...e.position }, items: e.drops, expiresAt: now + BALANCE.death.cacheLifetimeSeconds, recovered: false };
            next = { ...next, nextSerial: next.nextSerial + 1, deathCaches: { ...next.deathCaches, [cacheId]: cache } };
            events.push({ type: 'cache:created', cache });
          }
        }
      }
      next = withPlayer(next, p);
      // M14: the same swing hits bosses in the arc (hidden bosses are untargetable)
      const bossContent = ctx.content.bosses;
      if (bossContent) {
        const swinger = { ...player, facing: cmd.facing };
        const damage = playerMeleeDamage(swinger, ctx.content);
        for (const b of bossesInSwing(next, swinger)) {
          next = damageBoss(next, b.id, damage, player.id, { content: ctx.content, bosses: bossContent, random: ctx.random, isBlocked: zoneBlocker(next, ctx.isBlocked), now }, events);
        }
      }
      return { sim: next, events, accepted: true, reason: null };
    }
    case 'player:dodge': {
      const r = resolveDodge({ player, direction: cmd.direction, now });
      if (!r.ok) return reject(sim, env, r.reason);
      return { sim: withPlayer(sim, r.player), events: r.events, accepted: true, reason: null };
    }
    case 'player:use_ability':
      return useAbility(sim, env, player, ctx);
    case 'player:use_item': {
      const ref = player.inventory.hotbar[cmd.hotbarSlot];
      if (ref === null || ref === undefined) return reject(sim, env, 'INVALID_TARGET');
      const character = ctx.content.character(player.characterId);
      const healing = (character?.passive.effect.kind === 'healing_item_effect' ? character.passive.effect.multiplier : 1) * skillModifiers(player, ctx.content).healingItemMultiplier;
      const r = eatItem(player, ref, (id) => ctx.content.item(id), healing);
      if (r === 'NOT_EDIBLE' || r === 'INVALID_TARGET') return reject(sim, env, r);
      const itemId = player.inventory.slots[ref]?.itemId ?? '';
      const events: SimEvent[] = [{ type: 'player:ate', playerId: player.id, itemId }];
      if (r.healthRestored > 0) events.push({ type: 'player:healed', playerId: player.id, amount: r.healthRestored });
      let eaten = r.player;
      const grant = ctx.content.item(itemId)?.grantsStatus;
      if (grant && (grant.status === 'poison_ward' || grant.status === 'warmth')) {
        // a timed status refreshes to the full duration, never stacks (M13)
        const until = sim.worldSeconds + grant.durationSeconds;
        eaten = grant.status === 'poison_ward' ? { ...eaten, poisonWardUntil: until } : { ...eaten, warmthUntil: until };
        events.push({ type: 'player:status', playerId: player.id, status: grant.status, active: true, untilWorldSeconds: until });
      }
      return { sim: withPlayer(sim, eaten), events, accepted: true, reason: null };
    }
    case 'inventory:move_item': {
      const inv = moveItem(player.inventory, cmd.from, cmd.to, cmd.quantity, (id) => ctx.content.item(id));
      if (!inv) return reject(sim, env, 'INVALID_TARGET');
      return { sim: withPlayer(sim, { ...player, inventory: inv }), events: [], accepted: true, reason: null };
    }
    case 'storage:move_item': {
      const structure = sim.structures[cmd.structureEntityId];
      if (!structure || !structure.storage) return reject(sim, env, 'INVALID_TARGET');
      const info = ctx.content.structure(structure.structureId);
      const c = info ? footprintCenter(structure.tile, info.footprint, structure.rotation) : tileCenter(structure.tile.tx, structure.tile.ty);
      if (Math.hypot(c.x - player.position.x, c.y - player.position.y) > STRUCTURE_INTERACT_RANGE) return reject(sim, env, 'OUT_OF_RANGE');
      const r = moveBetweenPlayerAndStorage({ player, structure, from: cmd.from, to: cmd.to, content: ctx.content });
      if (!r.ok) return reject(sim, env, 'INVALID_TARGET');
      const next: IslandSim = { ...withPlayer(sim, r.player), structures: { ...sim.structures, [structure.id]: r.structure } };
      return { sim: next, events: [{ type: 'structure:storage', structureEntityId: structure.id, storage: r.structure.storage ?? [] }], accepted: true, reason: null };
    }
    case 'craft:request': {
      const recipe = ctx.content.recipe(cmd.recipeId);
      if (!recipe) return reject(sim, env, 'INVALID_TARGET');
      const stations = stationsInReach(sim, ctx.content, player.position, STRUCTURE_INTERACT_RANGE);
      const r = craft(player, recipe, stations, ctx.content);
      if (!r.ok) return reject(sim, env, r.reason);
      const events: SimEvent[] = [{ type: 'craft:completed', playerId: player.id, recipeId: recipe.id, output: r.output }];
      for (const u of newlyUnlockedRecipes(ctx.content, player, r.player)) events.push({ type: 'player:recipe_unlocked', playerId: player.id, recipeId: u.id });
      const m = grantMilestone(r.player, 'first_craft', ctx.content);
      events.push(...m.events);
      return { sim: withPlayer(sim, m.player), events, accepted: true, reason: null };
    }
    case 'structure:place': {
      const occupied = occupancyLookup(sim, ctx.content);
      const placingInfo = ctx.content.structure(cmd.structureId);
      if (placingInfo?.functions.includes('travel')) {
        const tiles = footprintTiles(cmd.tile, placingInfo.footprint, cmd.rotation);
        if (!tiles.some((t) => ctx.isDock(t.tx, t.ty))) return reject(sim, env, 'INVALID_PLACEMENT');
      }
      const r = placeStructure({ sim, playerId: player.id, origin: cmd.tile, structureId: cmd.structureId, rotation: cmd.rotation, content: ctx.content, isBuildable: ctx.isBuildable, occupied, maxRangeUnits: PLACEMENT_RANGE_UNITS });
      if (!r.ok) return reject(sim, env, r.reason);
      const info = ctx.content.structure(cmd.structureId);
      let p = r.player;
      const events: SimEvent[] = [{ type: 'structure:placed', playerId: player.id, structureEntityId: r.structure.id, structureId: cmd.structureId, structure: r.structure }];
      if (info?.functions.includes('camp_anchor')) {
        // 05 §15: placing a campfire always sets the owner's checkpoint
        const position = footprintCenter(r.structure.tile, info.footprint, r.structure.rotation);
        const checkpoint = { islandId: sim.islandId, kind: 'campfire' as const, entityId: r.structure.id };
        p = withCheckpoint(p, { checkpoint, position });
        events.push({ type: 'player:checkpoint_set', playerId: player.id, checkpoint, source: 'placed' });
      }
      const milestoneId = cmd.structureId === 'campfire' ? 'campfire_built' : cmd.structureId === 'workbench' ? 'workbench_built' : cmd.structureId === 'raft_dock' ? 'raft_built' : null;
      if (milestoneId) {
        const m = grantMilestone(p, milestoneId, ctx.content);
        p = m.player;
        events.push(...m.events);
      }
      return { sim: withPlayer(r.sim, p), events, accepted: true, reason: null };
    }
    case 'player:respawn': {
      if (player.lifeState !== 'dead' || player.respawnAt === null || now < player.respawnAt) return reject(sim, env, 'COOLDOWN');
      return { sim: withPlayer(sim, respawnedPlayer(player)), events: [{ type: 'player:respawned', playerId: player.id, position: player.respawnPoint.position }], accepted: true, reason: null };
    }
    case 'checkpoint:activate':
      return activateCheckpoint(sim, env, player, cmd.entityId, ctx);
    case 'skill:unlock': {
      const r = unlockSkill(player, ctx.content.skill(cmd.skillNodeId));
      if (!r.ok) return reject(sim, env, r.reason);
      return { sim: withPlayer(sim, r.player), events: [{ type: 'player:skill', playerId: player.id, skillNodeId: cmd.skillNodeId }], accepted: true, reason: null };
    }
    default:
      return reject(sim, env, 'INVALID_TARGET');
  }
}

function activateCheckpoint(sim: IslandSim, env: SimCommandEnvelope, player: SimPlayer, entityId: string, ctx: SimContext): ApplyResult {
  const within = (at: Vec2): boolean => Math.hypot(at.x - player.position.x, at.y - player.position.y) <= CHECKPOINT_ACTIVATION_RANGE_UNITS;
  let resolved: { checkpoint: { islandId: string; kind: 'waystone' | 'campfire'; entityId: string }; position: Vec2 } | null = null;
  const waystone = (ctx.waystones ?? []).find((w) => w.id === entityId);
  const structure = sim.structures[entityId];
  if (waystone) {
    if (!within(waystone.position)) return reject(sim, env, 'OUT_OF_RANGE');
    resolved = { checkpoint: { islandId: sim.islandId, kind: 'waystone', entityId }, position: waystone.position };
  } else if (structure) {
    const info = ctx.content.structure(structure.structureId);
    if (!info?.functions.includes('camp_anchor')) return reject(sim, env, 'NOT_A_CHECKPOINT');
    if (structure.ownerPlayerId !== player.id) return reject(sim, env, 'NOT_YOUR_CAMPFIRE');
    const position = footprintCenter(structure.tile, info.footprint, structure.rotation);
    if (!within(position)) return reject(sim, env, 'OUT_OF_RANGE');
    resolved = { checkpoint: { islandId: sim.islandId, kind: 'campfire', entityId }, position };
  } else if (sim.nodes[entityId] || sim.deathCaches[entityId] || sim.enemies[entityId] || sim.players[entityId]) {
    return reject(sim, env, 'NOT_A_CHECKPOINT');
  } else {
    return reject(sim, env, 'INVALID_TARGET');
  }
  const current = player.checkpoint;
  if (current.kind === resolved.checkpoint.kind && current.entityId === entityId && current.islandId === sim.islandId) return reject(sim, env, 'ALREADY_ACTIVE');
  return {
    sim: withPlayer(sim, withCheckpoint(player, resolved)),
    events: [{ type: 'player:checkpoint_set', playerId: player.id, checkpoint: resolved.checkpoint, source: 'activated' }],
    accepted: true,
    reason: null,
  };
}

export function respawnedPlayer(player: SimPlayer): SimPlayer {
  return {
    ...player,
    lifeState: 'alive',
    position: { ...player.respawnPoint.position },
    vitals: { health: BALANCE.health.max, hunger: Math.max(player.vitals.hunger, BALANCE.hunger.max * 0.5), stamina: BALANCE.stamina.max },
    respawnAt: null,
    starvingSeconds: 0,
    gather: null,
    invulnerableUntil: 0,
  };
}

function interact(sim: IslandSim, env: SimCommandEnvelope, player: SimPlayer, targetId: string, ctx: SimContext): ApplyResult {
  const now = sim.worldSeconds;
  if (player.gather) return reject(sim, env, 'BUSY');

  const node = sim.nodes[targetId];
  if (node) {
    const info = ctx.content.node(node.nodeId);
    if (!info) return reject(sim, env, 'INVALID_TARGET');
    const check = checkHarvest(player.position, node, info, player.inventory, (id) => ctx.content.item(id));
    if (!check.ok && check.reason) return reject(sim, env, check.reason);
    const character = ctx.content.character(player.characterId);
    let speed = 1;
    if (character?.passive.effect.kind === 'harvest_speed' && info.tags.includes(character.passive.effect.resourceTag)) speed *= character.passive.effect.multiplier;
    speed *= skillModifiers(player, ctx.content).harvestSpeed(info.tags);
    if (now < player.quickHarvestUntil && character?.active.effect.kind === 'quick_harvest') speed *= character.active.effect.speedMultiplier;
    const duration = info.harvestSeconds / speed;
    const gather = { nodeEntityId: targetId, commandId: env.commandId, startedAt: now, endsAt: now + duration };
    return { sim: withPlayer(sim, { ...player, gather }), events: [], accepted: true, reason: null };
  }

  const cache = sim.deathCaches[targetId];
  if (cache) {
    if (cache.recovered) return reject(sim, env, 'INVALID_TARGET');
    if (Math.hypot(cache.position.x - player.position.x, cache.position.y - player.position.y) > STRUCTURE_INTERACT_RANGE) return reject(sim, env, 'OUT_OF_RANGE');
    const add = addItems(player.inventory, cache.items, (id) => ctx.content.item(id));
    if (add.rejected.length > 0) return reject(sim, env, 'INVENTORY_FULL');
    const next: IslandSim = {
      ...withPlayer(sim, { ...player, inventory: add.inventory, deathCacheIds: player.deathCacheIds.filter((id) => id !== cache.id) }),
      deathCaches: { ...sim.deathCaches, [cache.id]: { ...cache, recovered: true, items: [] } },
    };
    return { sim: next, events: [{ type: 'cache:recovered', cacheId: cache.id, playerId: player.id, items: cache.items }], accepted: true, reason: null };
  }

  const structure = sim.structures[targetId];
  if (structure) {
    // Structures are used through crafting/storage commands; interacting just validates reach.
    const info = ctx.content.structure(structure.structureId);
    const c = info ? footprintCenter(structure.tile, info.footprint, structure.rotation) : tileCenter(structure.tile.tx, structure.tile.ty);
    if (Math.hypot(c.x - player.position.x, c.y - player.position.y) > STRUCTURE_INTERACT_RANGE) return reject(sim, env, 'OUT_OF_RANGE');
    return { sim, events: [], accepted: true, reason: null };
  }
  return reject(sim, env, 'INVALID_TARGET');
}

function useAbility(sim: IslandSim, env: SimCommandEnvelope, player: SimPlayer, ctx: SimContext): ApplyResult {
  const now = sim.worldSeconds;
  const character = ctx.content.character(player.characterId);
  if (!character) return reject(sim, env, 'INVALID_TARGET');
  if (now < player.abilityReadyAt) return reject(sim, env, 'COOLDOWN');
  if (player.vitals.stamina < character.active.staminaCost) return reject(sim, env, 'INSUFFICIENT_STAMINA');
  const effect = character.active.effect;
  const duration = effect.durationSeconds * skillModifiers(player, ctx.content).activeDurationMultiplier;
  let next: SimPlayer = { ...player, abilityReadyAt: now + character.active.cooldownSeconds, vitals: { ...player.vitals, stamina: player.vitals.stamina - character.active.staminaCost } };
  let simNext = sim;
  if (effect.kind === 'quick_harvest') {
    next = { ...next, quickHarvestUntil: now + duration };
  } else {
    const id = `${sim.islandId}:ward:${sim.nextSerial}`;
    simNext = { ...sim, nextSerial: sim.nextSerial + 1, healingZones: [...sim.healingZones, { id, ownerPlayerId: player.id, center: { ...player.position }, radiusUnits: effect.radiusUnits, healthPerSecond: effect.healthPerSecond, until: now + duration }] };
  }
  return { sim: withPlayer(simNext, next), events: [{ type: 'player:ability', playerId: player.id, kind: effect.kind }], accepted: true, reason: null };
}

/** Tiles taken by structures and resource nodes. */
export function occupancyLookup(sim: IslandSim, content: SimContent): (tx: number, ty: number) => boolean {
  const taken = new Set<string>();
  for (const n of Object.values(sim.nodes)) taken.add(`${n.tile.tx},${n.tile.ty}`);
  for (const s of Object.values(sim.structures)) {
    const info = content.structure(s.structureId);
    if (!info) continue;
    const w = s.rotation === 90 || s.rotation === 270 ? info.footprint.height : info.footprint.width;
    const h = s.rotation === 90 || s.rotation === 270 ? info.footprint.width : info.footprint.height;
    for (let y = s.tile.ty; y < s.tile.ty + h; y += 1) for (let x = s.tile.tx; x < s.tile.tx + w; x += 1) taken.add(`${x},${y}`);
  }
  return (tx, ty) => taken.has(`${tx},${ty}`);
}

export { applyDamageToPlayer, discoverItems };
