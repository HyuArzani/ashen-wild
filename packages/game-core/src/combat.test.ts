import { describe, expect, it } from 'vitest';
import {
  applyDamageToPlayer,
  ATTACK_COOLDOWN_SECONDS,
  ATTACK_ARC_RADIANS,
  ATTACK_RANGE_UNITS,
  DODGE_DURATION_SECONDS,
  DODGE_INVULNERABLE_SECONDS,
  DODGE_SPEED_MULTIPLIER,
  dodgeMoveVector,
  ENEMY_RESPAWN_SECONDS,
  facingVector,
  findBestArmor,
  findBestWeapon,
  inAttackArc,
  resolveDodge,
  resolvePlayerAttack,
} from './combat';
import { BALANCE } from './constants';
import { createEnemy } from './enemy-ai';
import type { Vec2 } from './ids';
import { createInventory } from './inventory';
import type { ItemInfo } from './items';
import type { CharacterInfo, EnemyInfo, SimContent } from './sim/content';
import type { SimEnemy, SimEvent, SimPlayer } from './sim/state';
import type { InventorySlot } from './state';

const items: Record<string, ItemInfo> = {
  wooden_club: { id: 'wooden_club', stackSize: 1, durability: 70, weaponDamage: 18, bound: false },
  field_knife: { id: 'field_knife', stackSize: 1, durability: 50, weaponDamage: 8, tool: { kind: 'knife', tier: 1, power: 1 }, bound: false },
  padded_vest: { id: 'padded_vest', stackSize: 1, durability: 100, armor: { damageReduction: 0.1 }, bound: false },
  raw_meat: { id: 'raw_meat', stackSize: 20, bound: false },
  plant_fiber: { id: 'plant_fiber', stackSize: 40, bound: false },
  ancient_shard: { id: 'ancient_shard', stackSize: 10, bound: false },
  stone: { id: 'stone', stackSize: 30, bound: false },
};

const characters: Record<string, CharacterInfo> = {
  rowan: {
    id: 'rowan',
    passive: { effect: { kind: 'harvest_speed', resourceTag: 'wood', multiplier: 1.15 } },
    active: { cooldownSeconds: 45, staminaCost: 20, effect: { kind: 'quick_harvest', durationSeconds: 10, speedMultiplier: 1.5, bonusYield: 1 } },
    meleeDamageMultiplier: 1,
    startingKit: [], skillNodeIds: [],
  },
  mira: {
    id: 'mira',
    passive: { effect: { kind: 'healing_item_effect', multiplier: 1.15 } },
    active: { cooldownSeconds: 60, staminaCost: 25, effect: { kind: 'healing_zone', durationSeconds: 8, radiusUnits: 96, healthPerSecond: 3 } },
    meleeDamageMultiplier: 0.95,
    startingKit: [], skillNodeIds: [],
  },
};

const enemyInfos: Record<string, EnemyInfo> = {
  bramble_boar: {
    id: 'bramble_boar',
    behavior: 'charger',
    health: 65,
    damage: 16,
    moveSpeed: 120,
    detectRangeUnits: 260,
    attackRangeUnits: 200,
    attackCooldownSeconds: 2.5,
    telegraphSeconds: 0.6,
    recoverySeconds: 0.8,
    leashRangeUnits: 400,
    retreatBelowHealthFraction: null,
    drops: [
      { itemId: 'raw_meat', min: 1, max: 2, chance: 1 },
      { itemId: 'plant_fiber', min: 1, max: 1, chance: 0.5 },
    ],
    skillPointsOnFirstKill: 1,
  },
  gloam_mite: {
    id: 'gloam_mite',
    behavior: 'lunger',
    health: 28,
    damage: 8,
    moveSpeed: 150,
    detectRangeUnits: 200,
    attackRangeUnits: 60,
    attackCooldownSeconds: 1.2,
    telegraphSeconds: 0.3,
    recoverySeconds: 0.4,
    leashRangeUnits: 300,
    retreatBelowHealthFraction: 0.3,
    drops: [{ itemId: 'plant_fiber', min: 1, max: 2, chance: 1 }],
    skillPointsOnFirstKill: 1,
  },
  hollow_sentinel: {
    id: 'hollow_sentinel',
    behavior: 'guardian',
    health: 180,
    damage: 22,
    moveSpeed: 60,
    detectRangeUnits: 180,
    attackRangeUnits: 80,
    attackCooldownSeconds: 3,
    telegraphSeconds: 1,
    recoverySeconds: 1.2,
    leashRangeUnits: 250,
    retreatBelowHealthFraction: null,
    drops: [
      { itemId: 'ancient_shard', min: 1, max: 1, chance: 1 },
      { itemId: 'stone', min: 1, max: 2, chance: 1 },
    ],
    skillPointsOnFirstKill: 2,
  },
};

const content: SimContent = {
  item: (id) => items[id],
  node: () => undefined,
  recipe: () => undefined,
  recipes: () => [],
  structure: () => undefined,
  enemy: (id) => enemyInfos[id],
  character: (id) => characters[id],
  milestone: () => undefined,
  skill: () => undefined,
};

function makePlayer(slots: readonly InventorySlot[] = [], overrides: Partial<SimPlayer> = {}): SimPlayer {
  const inventory = createInventory(6, 3);
  slots.forEach((s, i) => {
    inventory.slots[i] = s;
  });
  return {
    id: 'p1',
    userId: 'u1',
    characterId: 'rowan',
    displayName: 'Ash',
    islandId: 'isle',
    position: { x: 500, y: 500 },
    facing: 'e',
    vitals: { health: 100, hunger: 100, stamina: 100 },
    lifeState: 'alive',
    inventory,
    equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [],
    unlockedSkillIds: [],
    skillPoints: 0,
    respawnPoint: { islandId: 'isle', position: { x: 500, y: 500 } },
    checkpoint: { islandId: 'isle', kind: 'spawn', entityId: null },
    deathCacheIds: [],
    milestoneIds: [],
    discoveredItemIds: [],
    discoveredPoiIds: [],
    attackReadyAt: 0,
    dodgeUntil: 0,
    invulnerableUntil: 0,
    abilityReadyAt: 0,
    quickHarvestUntil: 0,
    gather: null,
    respawnAt: null,
    starvingSeconds: 0,
    lastDamagedAt: -1e9,
    ...overrides,
  };
}

function makeEnemy(id: string, enemyId: string, position: Vec2, overrides: Partial<SimEnemy> = {}): SimEnemy {
  const info = enemyInfos[enemyId];
  if (!info) throw new Error(`unknown enemy ${enemyId}`);
  return { ...createEnemy({ id, enemyId, zoneId: 'z1', position, info }), ...overrides };
}

const club = (durability = 70): InventorySlot => ({ itemId: 'wooden_club', quantity: 1, durability });
const knife: InventorySlot = { itemId: 'field_knife', quantity: 1, durability: 50 };
const vest = (durability = 100): InventorySlot => ({ itemId: 'padded_vest', quantity: 1, durability });
const sequence = (values: number[]) => {
  let i = 0;
  return () => values[i++] ?? 0;
};
const never = () => 0.99;
const types = (events: SimEvent[]) => events.map((e) => e.type);

describe('weapon and armor selection', () => {
  it('picks the highest-damage weapon and counts the knife as a weak weapon', () => {
    const p = makePlayer([knife, club()]);
    expect(findBestWeapon(p.inventory, content.item)).toEqual({ slot: 1, itemId: 'wooden_club', damage: 18 });
    expect(findBestWeapon(makePlayer([knife]).inventory, content.item)).toEqual({ slot: 0, itemId: 'field_knife', damage: 8 });
    expect(findBestWeapon(makePlayer().inventory, content.item)).toBeNull();
  });

  it('finds armor by damage reduction', () => {
    expect(findBestArmor(makePlayer([club(), vest()]).inventory, content.item)).toEqual({ slot: 1, itemId: 'padded_vest', damageReduction: 0.1 });
    expect(findBestArmor(makePlayer([club()]).inventory, content.item)).toBeNull();
  });
});

describe('attack arc', () => {
  it('facing vectors are unit length', () => {
    expect(facingVector('e')).toEqual({ x: 1, y: 0 });
    expect(facingVector('s')).toEqual({ x: 0, y: 1 });
    const ne = facingVector('ne');
    expect(Math.hypot(ne.x, ne.y)).toBeCloseTo(1);
    expect(ne.y).toBeLessThan(0);
  });

  it('accepts targets inside the arc and range only', () => {
    const o = { x: 500, y: 500 };
    expect(inAttackArc(o, 'e', { x: 540, y: 500 }, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS)).toBe(true);
    expect(inAttackArc(o, 'e', { x: 540, y: 520 }, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS)).toBe(true);
    expect(inAttackArc(o, 'e', { x: 460, y: 500 }, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS)).toBe(false);
    expect(inAttackArc(o, 'e', { x: 500, y: 550 }, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS)).toBe(false);
    expect(inAttackArc(o, 'e', { x: 600, y: 500 }, ATTACK_RANGE_UNITS, ATTACK_ARC_RADIANS)).toBe(false);
  });
});

describe('resolvePlayerAttack', () => {
  const enemies = () => ({
    front: makeEnemy('front', 'bramble_boar', { x: 540, y: 500 }),
    side: makeEnemy('side', 'bramble_boar', { x: 500, y: 550 }),
    far: makeEnemy('far', 'bramble_boar', { x: 600, y: 500 }),
  });

  it('hits only enemies inside the arc and range and emits player:attacked', () => {
    const r = resolvePlayerAttack({ player: makePlayer([club()]), enemies: enemies(), content, now: 10, random: never });
    if (!r.ok) throw new Error(r.reason);
    expect(r.events[0]).toEqual({ type: 'player:attacked', playerId: 'p1', facing: 'e', hitEntityIds: ['front'] });
    expect(r.enemies['front']?.health).toBe(65 - 18);
    expect(r.enemies['side']?.health).toBe(65);
    expect(r.enemies['far']?.health).toBe(65);
    expect(r.player.attackReadyAt).toBe(10 + ATTACK_COOLDOWN_SECONDS);
  });

  it('enforces the cooldown (scenario 8): a second attack inside the window is rejected', () => {
    const first = resolvePlayerAttack({ player: makePlayer([club()]), enemies: enemies(), content, now: 10, random: never });
    if (!first.ok) throw new Error(first.reason);
    const second = resolvePlayerAttack({ player: first.player, enemies: first.enemies, content, now: 10.1, random: never });
    expect(second).toEqual({ ok: false, reason: 'COOLDOWN' });
    const third = resolvePlayerAttack({ player: first.player, enemies: first.enemies, content, now: 10 + ATTACK_COOLDOWN_SECONDS, random: never });
    expect(third.ok).toBe(true);
  });

  it('rejects dead and busy players', () => {
    expect(resolvePlayerAttack({ player: makePlayer([], { lifeState: 'dead' }), enemies: {}, content, now: 0, random: never })).toEqual({ ok: false, reason: 'NOT_ALIVE' });
    const busy = makePlayer([], { gather: { nodeEntityId: 'n', commandId: 'c', startedAt: 0, endsAt: 2 } });
    expect(resolvePlayerAttack({ player: busy, enemies: {}, content, now: 0, random: never })).toEqual({ ok: false, reason: 'BUSY' });
  });

  it('rounds damage after the character multiplier (Mira 0.95)', () => {
    const mira = makePlayer([club()], { characterId: 'mira' });
    const r = resolvePlayerAttack({ player: mira, enemies: enemies(), content, now: 0, random: never });
    if (!r.ok) throw new Error(r.reason);
    expect(r.enemies['front']?.health).toBe(65 - 17);
    const unarmed = resolvePlayerAttack({ player: makePlayer([], { characterId: 'mira' }), enemies: enemies(), content, now: 0, random: never });
    if (!unarmed.ok) throw new Error(unarmed.reason);
    expect(unarmed.enemies['front']?.health).toBe(65 - 5);
  });

  it('wears the weapon once per connecting swing and emits tool:broke when it breaks', () => {
    const hit = resolvePlayerAttack({ player: makePlayer([club()]), enemies: enemies(), content, now: 0, random: never });
    if (!hit.ok) throw new Error(hit.reason);
    expect(hit.player.inventory.slots[0]?.durability).toBe(69);

    const miss = resolvePlayerAttack({ player: makePlayer([club()], { facing: 'w' }), enemies: enemies(), content, now: 0, random: never });
    if (!miss.ok) throw new Error(miss.reason);
    expect(miss.player.inventory.slots[0]?.durability).toBe(70);
    expect(types(miss.events)).toEqual(['player:attacked']);

    const last = resolvePlayerAttack({ player: makePlayer([club(1)]), enemies: enemies(), content, now: 0, random: never });
    if (!last.ok) throw new Error(last.reason);
    expect(last.player.inventory.slots[0]).toBeNull();
    expect(last.events).toContainEqual({ type: 'tool:broke', playerId: 'p1', itemId: 'wooden_club' });
  });

  it('kills enemies, rolls drops with the provided random and schedules respawn', () => {
    const weak = { front: makeEnemy('front', 'bramble_boar', { x: 540, y: 500 }, { health: 10 }) };
    // meat: chance roll 0.2 < 1 passes, quantity roll 0.99 -> 1 + floor(0.99 * 2) = 2; fiber: 0.9 >= 0.5 fails
    const r = resolvePlayerAttack({ player: makePlayer([club()]), enemies: weak, content, now: 50, random: sequence([0.2, 0.99, 0.9]) });
    if (!r.ok) throw new Error(r.reason);
    expect(r.enemies['front']).toMatchObject({ ai: 'dead', health: 0, respawnAt: 50 + ENEMY_RESPAWN_SECONDS, targetPlayerId: null });
    expect(r.events).toContainEqual({ type: 'enemy:died', enemyEntityId: 'front', drops: [{ itemId: 'raw_meat', quantity: 2 }], byPlayerId: 'p1', position: { x: 540, y: 500 } });
    const again = resolvePlayerAttack({ player: { ...r.player, attackReadyAt: 0 }, enemies: r.enemies, content, now: 60, random: never });
    if (!again.ok) throw new Error(again.reason);
    expect(again.events[0]).toMatchObject({ hitEntityIds: [] });
  });

  it('aggroes passive enemies but does not interrupt telegraphs or attacks', () => {
    const es = {
      idle: makeEnemy('idle', 'bramble_boar', { x: 530, y: 500 }),
      tele: makeEnemy('tele', 'bramble_boar', { x: 540, y: 510 }, { ai: 'telegraph', attack: 'charge', targetPlayerId: 'p2' }),
    };
    const r = resolvePlayerAttack({ player: makePlayer(), enemies: es, content, now: 3, random: never });
    if (!r.ok) throw new Error(r.reason);
    expect(r.enemies['idle']).toMatchObject({ ai: 'detect', targetPlayerId: 'p1', lastHitAt: 3 });
    expect(r.enemies['tele']).toMatchObject({ ai: 'telegraph', attack: 'charge', targetPlayerId: 'p2', lastHitAt: 3 });
    expect(types(r.events)).toEqual(['player:attacked', 'enemy:damaged', 'enemy:damaged']);
    expect(es['idle']?.ai).toBe('idle');
  });
});

describe('dodge', () => {
  it('costs stamina, sets windows and facing, and is rejected without enough stamina', () => {
    const r = resolveDodge({ player: makePlayer(), direction: { x: 0, y: -1 }, now: 5 });
    if (!r.ok) throw new Error(r.reason);
    expect(r.player.vitals.stamina).toBe(100 - BALANCE.stamina.dodgeCost);
    expect(r.player.facing).toBe('n');
    expect(r.player.dodgeUntil).toBe(5 + DODGE_DURATION_SECONDS);
    expect(r.player.invulnerableUntil).toBe(5 + DODGE_INVULNERABLE_SECONDS);
    expect(r.events).toEqual([{ type: 'player:dodged', playerId: 'p1' }]);
    expect(resolveDodge({ player: r.player, direction: { x: 1, y: 0 }, now: 5.1 })).toEqual({ ok: false, reason: 'COOLDOWN' });

    const tired = makePlayer([], { vitals: { health: 100, hunger: 100, stamina: 20 } });
    expect(resolveDodge({ player: tired, direction: { x: 1, y: 0 }, now: 0 })).toEqual({ ok: false, reason: 'INSUFFICIENT_STAMINA' });
    expect(resolveDodge({ player: makePlayer([], { lifeState: 'dead' }), direction: { x: 1, y: 0 }, now: 0 })).toEqual({ ok: false, reason: 'NOT_ALIVE' });
  });

  it('keeps the current facing for a zero direction and reports the dodge move vector while active', () => {
    const r = resolveDodge({ player: makePlayer([], { facing: 'w' }), direction: { x: 0, y: 0 }, now: 0 });
    if (!r.ok) throw new Error(r.reason);
    expect(r.player.facing).toBe('w');
    expect(dodgeMoveVector(r.player, 0.1)).toEqual({ x: -DODGE_SPEED_MULTIPLIER, y: 0 });
    expect(dodgeMoveVector(r.player, DODGE_DURATION_SECONDS)).toBeNull();
  });
});

describe('applyDamageToPlayer', () => {
  it('ignores damage while invulnerable during a dodge, then applies it', () => {
    const dodged = resolveDodge({ player: makePlayer(), direction: { x: 1, y: 0 }, now: 10 });
    if (!dodged.ok) throw new Error(dodged.reason);
    const during = applyDamageToPlayer({ player: dodged.player, amount: 16, sourceEntityId: 'e1', content, now: 10.1 });
    expect(during.player).toBe(dodged.player);
    expect(during.events).toEqual([]);
    const after = applyDamageToPlayer({ player: dodged.player, amount: 16, sourceEntityId: 'e1', content, now: 10 + DODGE_INVULNERABLE_SECONDS });
    expect(after.player.vitals.health).toBe(84);
    expect(after.player.lastDamagedAt).toBe(10 + DODGE_INVULNERABLE_SECONDS);
    expect(after.events).toEqual([{ type: 'player:damaged', playerId: 'p1', amount: 16, sourceEntityId: 'e1' }]);
  });

  it('reduces damage by armor, floors to at least 1, and wears the armor', () => {
    const r = applyDamageToPlayer({ player: makePlayer([vest()]), amount: 22, sourceEntityId: null, content, now: 1 });
    expect(r.player.vitals.health).toBe(100 - 19);
    expect(r.player.inventory.slots[0]?.durability).toBe(99);
    const tiny = applyDamageToPlayer({ player: makePlayer([vest()]), amount: 1, sourceEntityId: null, content, now: 1 });
    expect(tiny.player.vitals.health).toBe(99);
    const broke = applyDamageToPlayer({ player: makePlayer([vest(1)]), amount: 10, sourceEntityId: null, content, now: 1 });
    expect(broke.player.inventory.slots[0]).toBeNull();
    expect(types(broke.events)).toEqual(['tool:broke', 'player:damaged']);
  });

  it('kills the player at zero health and schedules respawn without a cache', () => {
    const hurt = makePlayer([], { vitals: { health: 10, hunger: 50, stamina: 50 }, gather: { nodeEntityId: 'n', commandId: 'c', startedAt: 0, endsAt: 9 } });
    const r = applyDamageToPlayer({ player: hurt, amount: 50, sourceEntityId: 'boar', content, now: 20 });
    expect(r.died).toBe(true);
    expect(r.player).toMatchObject({ lifeState: 'dead', respawnAt: 20 + BALANCE.death.respawnDelaySeconds, gather: null });
    expect(r.player.vitals.health).toBe(0);
    expect(types(r.events)).toEqual(['player:damaged', 'player:died']);
    expect(r.events[1]).toEqual({ type: 'player:died', playerId: 'p1', cacheId: null });
    const dead = applyDamageToPlayer({ player: r.player, amount: 5, sourceEntityId: null, content, now: 21 });
    expect(dead.events).toEqual([]);
    expect(dead.died).toBe(false);
  });
});
