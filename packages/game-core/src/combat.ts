import { BALANCE } from './constants';
import type { Vec2 } from './ids';
import { wearTool } from './inventory';
import type { ItemLookup } from './items';
import { facingFromVector } from './movement';
import type { EnemyDropInfo, SimContent } from './sim/content';
import type { SimEnemy, SimEvent, SimPlayer } from './sim/state';
import type { Facing, Inventory, ItemStack } from './state';

/**
 * Player combat rules (02_GDD §10): basic attack, dodge and incoming damage.
 * Pure functions; the simulation owner applies the returned state. Times are
 * world seconds.
 */

/** ASSUMPTION: damage of a bare-handed attack. */
export const UNARMED_DAMAGE = 5;
/** ASSUMPTION: seconds between basic attacks. */
export const ATTACK_COOLDOWN_SECONDS = 0.45;
/** ASSUMPTION: melee reach in world units. */
export const ATTACK_RANGE_UNITS = 56;
/** ASSUMPTION: total swing arc centred on the facing direction. */
export const ATTACK_ARC_RADIANS = Math.PI * 0.75;
/** ASSUMPTION: dodge movement window. */
export const DODGE_DURATION_SECONDS = 0.3;
/** ASSUMPTION: invulnerability window at the start of a dodge. */
export const DODGE_INVULNERABLE_SECONDS = 0.2;
/** ASSUMPTION: dodge speed relative to base walk speed. */
export const DODGE_SPEED_MULTIPLIER = 2.6;
/** ASSUMPTION: durability lost by a weapon per attack that connects. */
export const WEAPON_WEAR_PER_HIT = 1;
/** ASSUMPTION: seconds an enemy outside its attack windows holds still after being hit. */
export const HIT_STAGGER_SECONDS = 0.25;
/** ASSUMPTION: seconds before a killed enemy respawns at its zone. */
export const ENEMY_RESPAWN_SECONDS = 300;
/** ASSUMPTION: enemy body radius used when testing the player's swing. */
export const ENEMY_HIT_RADIUS_UNITS = 14;

const DIAG = Math.SQRT1_2;
const FACING_VECTORS: Record<Facing, Vec2> = {
  n: { x: 0, y: -1 },
  ne: { x: DIAG, y: -DIAG },
  e: { x: 1, y: 0 },
  se: { x: DIAG, y: DIAG },
  s: { x: 0, y: 1 },
  sw: { x: -DIAG, y: DIAG },
  w: { x: -1, y: 0 },
  nw: { x: -DIAG, y: -DIAG },
};

/** Unit vector for a facing (screen space, +y down). */
export function facingVector(f: Facing): Vec2 {
  const v = FACING_VECTORS[f];
  return { x: v.x, y: v.y };
}

export interface WeaponMatch {
  slot: number;
  itemId: string;
  damage: number;
}

/** Highest-damage weapon in the inventory (the field knife counts as a weak weapon). */
export function findBestWeapon(inv: Inventory, lookup: ItemLookup): WeaponMatch | null {
  let best: WeaponMatch | null = null;
  for (let slot = 0; slot < inv.slots.length; slot++) {
    const s = inv.slots[slot];
    if (!s) continue;
    const damage = lookup(s.itemId)?.weaponDamage;
    if (damage === undefined || damage <= 0) continue;
    if (!best || damage > best.damage) best = { slot, itemId: s.itemId, damage };
  }
  return best;
}

export interface ArmorMatch {
  slot: number;
  itemId: string;
  damageReduction: number;
}

/** Highest damage-reduction armor in the inventory. */
export function findBestArmor(inv: Inventory, lookup: ItemLookup): ArmorMatch | null {
  let best: ArmorMatch | null = null;
  for (let slot = 0; slot < inv.slots.length; slot++) {
    const s = inv.slots[slot];
    if (!s) continue;
    const reduction = lookup(s.itemId)?.armor?.damageReduction;
    if (reduction === undefined || reduction <= 0) continue;
    if (!best || reduction > best.damageReduction) best = { slot, itemId: s.itemId, damageReduction: reduction };
  }
  return best;
}

/**
 * Whether a circular target is inside a sector of `arcRadians` total width
 * centred on `dir`, out to `rangeUnits`. The target radius widens both the
 * reach and the angular tolerance so a body grazing the edge still counts.
 */
export function inArc(origin: Vec2, dir: Vec2, target: Vec2, rangeUnits: number, arcRadians: number, targetRadiusUnits: number): boolean {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dist = Math.hypot(dx, dy);
  if (dist - targetRadiusUnits > rangeUnits) return false;
  if (dist <= targetRadiusUnits) return true;
  const dirLen = Math.hypot(dir.x, dir.y);
  if (dirLen === 0) return false;
  const cos = (dx * dir.x + dy * dir.y) / (dist * dirLen);
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
  const tolerance = Math.asin(Math.min(1, targetRadiusUnits / dist));
  return angle <= arcRadians / 2 + tolerance;
}

export function inAttackArc(origin: Vec2, facing: Facing, target: Vec2, rangeUnits: number, arcRadians: number, targetRadiusUnits = ENEMY_HIT_RADIUS_UNITS): boolean {
  return inArc(origin, facingVector(facing), target, rangeUnits, arcRadians, targetRadiusUnits);
}

export function rollDrops(drops: readonly EnemyDropInfo[], random: () => number): ItemStack[] {
  const out: ItemStack[] = [];
  for (const d of drops) {
    if (random() >= d.chance) continue;
    const quantity = d.min + Math.floor(random() * (d.max - d.min + 1));
    if (quantity > 0) out.push({ itemId: d.itemId, quantity });
  }
  return out;
}

export type AttackResult =
  | { ok: true; player: SimPlayer; enemies: Record<string, SimEnemy>; events: SimEvent[] }
  | { ok: false; reason: 'COOLDOWN' | 'NOT_ALIVE' | 'BUSY' };

/** Resolves one basic attack against every living enemy inside the swing arc. */
export function resolvePlayerAttack(args: { player: SimPlayer; enemies: Record<string, SimEnemy>; content: SimContent; now: number; random: () => number }): AttackResult {
  const { player, enemies, content, now, random } = args;
  if (player.lifeState !== 'alive') return { ok: false, reason: 'NOT_ALIVE' };
  if (player.gather) return { ok: false, reason: 'BUSY' };
  if (now < player.attackReadyAt) return { ok: false, reason: 'COOLDOWN' };

  const weapon = findBestWeapon(player.inventory, (id) => content.item(id));
  const multiplier = content.character(player.characterId)?.meleeDamageMultiplier ?? 1;
  const damage = Math.round((weapon?.damage ?? UNARMED_DAMAGE) * multiplier);
  const dir = facingVector(player.facing);

  const nextEnemies: Record<string, SimEnemy> = { ...enemies };
  const hitEntityIds: string[] = [];
  const enemyEvents: SimEvent[] = [];
  for (const [id, enemy] of Object.entries(enemies)) {
    if (enemy.ai === 'dead') continue;
    if (!inArc(player.position, dir, enemy.position, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS, ENEMY_HIT_RADIUS_UNITS)) continue;
    hitEntityIds.push(id);
    const health = Math.max(0, enemy.health - damage);
    if (health === 0) {
      const drops = rollDrops(content.enemy(enemy.enemyId)?.drops ?? [], random);
      nextEnemies[id] = { ...enemy, health: 0, ai: 'dead', attack: null, attackLanded: false, targetPlayerId: null, lastHitAt: now, respawnAt: now + ENEMY_RESPAWN_SECONDS };
      enemyEvents.push({ type: 'enemy:died', enemyEntityId: id, drops, byPlayerId: player.id, position: enemy.position });
      continue;
    }
    // Telegraphs and active attacks stay readable: only passive states re-target.
    const aggro = enemy.ai === 'idle' || enemy.ai === 'patrol' || enemy.ai === 'detect';
    nextEnemies[id] = aggro ? { ...enemy, health, lastHitAt: now, ai: 'detect', targetPlayerId: player.id, patrolTarget: null } : { ...enemy, health, lastHitAt: now };
    enemyEvents.push({ type: 'enemy:damaged', enemyEntityId: id, amount: damage, byPlayerId: player.id });
  }

  let inventory = player.inventory;
  const wearEvents: SimEvent[] = [];
  if (weapon && hitEntityIds.length > 0) {
    const worn = wearTool(inventory, weapon.slot, WEAPON_WEAR_PER_HIT);
    inventory = worn.inventory;
    if (worn.broke) wearEvents.push({ type: 'tool:broke', playerId: player.id, itemId: weapon.itemId });
  }

  return {
    ok: true,
    player: { ...player, inventory, attackReadyAt: now + ATTACK_COOLDOWN_SECONDS },
    enemies: nextEnemies,
    events: [{ type: 'player:attacked', playerId: player.id, facing: player.facing, hitEntityIds }, ...enemyEvents, ...wearEvents],
  };
}

export type DodgeResult =
  | { ok: true; player: SimPlayer; events: SimEvent[] }
  | { ok: false; reason: 'INSUFFICIENT_STAMINA' | 'NOT_ALIVE' | 'COOLDOWN' | 'BUSY' };

/** Starts a dodge: costs stamina, turns the player toward `direction` and opens the invulnerability window. */
export function resolveDodge(args: { player: SimPlayer; direction: Vec2; now: number }): DodgeResult {
  const { player, direction, now } = args;
  if (player.lifeState !== 'alive') return { ok: false, reason: 'NOT_ALIVE' };
  if (player.gather) return { ok: false, reason: 'BUSY' };
  if (now < player.dodgeUntil) return { ok: false, reason: 'COOLDOWN' };
  if (player.vitals.stamina < BALANCE.stamina.dodgeCost) return { ok: false, reason: 'INSUFFICIENT_STAMINA' };
  return {
    ok: true,
    player: {
      ...player,
      facing: facingFromVector(direction, player.facing),
      vitals: { ...player.vitals, stamina: player.vitals.stamina - BALANCE.stamina.dodgeCost },
      dodgeUntil: now + DODGE_DURATION_SECONDS,
      invulnerableUntil: now + DODGE_INVULNERABLE_SECONDS,
    },
    events: [{ type: 'player:dodged', playerId: player.id }],
  };
}

/** Movement input to apply while a dodge is active (multiplied by base speed by the caller), else null. */
export function dodgeMoveVector(player: SimPlayer, now: number): Vec2 | null {
  if (now >= player.dodgeUntil) return null;
  const v = facingVector(player.facing);
  return { x: v.x * DODGE_SPEED_MULTIPLIER, y: v.y * DODGE_SPEED_MULTIPLIER };
}

/** Applies incoming damage through armor; kills the player at zero health. The death cache is created by the caller. */
export function applyDamageToPlayer(args: { player: SimPlayer; amount: number; sourceEntityId: string | null; content: SimContent; now: number }): { player: SimPlayer; events: SimEvent[]; died: boolean } {
  const { player, amount, sourceEntityId, content, now } = args;
  if (player.lifeState !== 'alive' || now < player.invulnerableUntil || amount <= 0) return { player, events: [], died: false };

  const events: SimEvent[] = [];
  let inventory = player.inventory;
  let dealt = amount;
  const armor = findBestArmor(inventory, (id) => content.item(id));
  if (armor) {
    dealt = Math.max(1, Math.floor(amount * (1 - armor.damageReduction)));
    const worn = wearTool(inventory, armor.slot, 1);
    inventory = worn.inventory;
    if (worn.broke) events.push({ type: 'tool:broke', playerId: player.id, itemId: armor.itemId });
  }

  const health = Math.max(0, player.vitals.health - dealt);
  events.push({ type: 'player:damaged', playerId: player.id, amount: dealt, sourceEntityId });
  const base: SimPlayer = { ...player, inventory, vitals: { ...player.vitals, health }, lastDamagedAt: now };
  if (health > 0) return { player: base, events, died: false };

  events.push({ type: 'player:died', playerId: player.id, cacheId: null });
  return {
    player: { ...base, lifeState: 'dead', respawnAt: now + BALANCE.death.respawnDelaySeconds, gather: null },
    events,
    died: true,
  };
}
