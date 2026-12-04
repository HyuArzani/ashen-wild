import { BALANCE } from './constants';
import type { ItemLookup } from './items';
import type { Vitals } from './state';
import type { SimPlayer } from './sim/state';

/** Hunger, starvation, stamina and eating (02_GDD §6). Pure; times in seconds. */

const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, v));

export interface VitalsTick {
  vitals: Vitals;
  starvingSeconds: number;
  /** True on the tick starvation damage begins. */
  startedStarving: boolean;
  starvationDamage: number;
}

/** Drains hunger, applies starvation after the grace period, regenerates stamina. */
export function tickVitals(player: Pick<SimPlayer, 'vitals' | 'starvingSeconds' | 'gather' | 'dodgeUntil'>, dt: number, now: number, hungerMultiplier = 1): VitalsTick {
  const hunger = clamp(player.vitals.hunger - (dt * hungerMultiplier) / BALANCE.hunger.secondsPerPoint, BALANCE.hunger.max);
  let starvingSeconds = player.starvingSeconds;
  let starvationDamage = 0;
  let startedStarving = false;
  if (hunger <= 0) {
    const before = starvingSeconds;
    starvingSeconds += dt;
    if (starvingSeconds > BALANCE.hunger.starvationGraceSeconds) {
      const active = Math.min(dt, starvingSeconds - BALANCE.hunger.starvationGraceSeconds);
      starvationDamage = active * BALANCE.hunger.starvationHealthPerSecond;
      startedStarving = before <= BALANCE.hunger.starvationGraceSeconds;
    }
  } else {
    starvingSeconds = 0;
  }
  // stamina regenerates outside actions (dodging or gathering)
  const acting = player.gather !== null || now < player.dodgeUntil;
  const stamina = acting ? player.vitals.stamina : clamp(player.vitals.stamina + BALANCE.stamina.regenPerSecond * dt, BALANCE.stamina.max);
  const health = clamp(player.vitals.health - starvationDamage, BALANCE.health.max);
  return { vitals: { health, hunger, stamina }, starvingSeconds, startedStarving, starvationDamage };
}

export interface EatResult {
  player: SimPlayer;
  hungerRestored: number;
  healthRestored: number;
}

/**
 * Consumes one unit of a food item from a hotbar or inventory slot.
 * `healingMultiplier` applies the character passive to the health part.
 */
export function eatItem(player: SimPlayer, slot: number, lookup: ItemLookup, healingMultiplier = 1): EatResult | 'NOT_EDIBLE' | 'INVALID_TARGET' {
  const stack = player.inventory.slots[slot];
  if (!stack) return 'INVALID_TARGET';
  const info = lookup(stack.itemId);
  if (!info?.food) return 'NOT_EDIBLE';
  const slots = [...player.inventory.slots];
  slots[slot] = stack.quantity > 1 ? { ...stack, quantity: stack.quantity - 1 } : null;
  const hotbar = player.inventory.hotbar.map((ref) => (ref === slot && slots[slot] === null ? null : ref));
  const hungerRestored = Math.min(info.food.hunger, BALANCE.hunger.max - player.vitals.hunger);
  const healAmount = Math.round(info.food.health * healingMultiplier);
  const healthRestored = Math.min(healAmount, BALANCE.health.max - player.vitals.health);
  return {
    player: {
      ...player,
      inventory: { slots, hotbar },
      vitals: { ...player.vitals, hunger: player.vitals.hunger + hungerRestored, health: player.vitals.health + healthRestored },
      starvingSeconds: hungerRestored > 0 ? 0 : player.starvingSeconds,
    },
    hungerRestored,
    healthRestored,
  };
}

export function healPlayer(player: SimPlayer, amount: number): { player: SimPlayer; healed: number } {
  if (player.lifeState !== 'alive') return { player, healed: 0 };
  const healed = Math.min(amount, BALANCE.health.max - player.vitals.health);
  if (healed <= 0) return { player, healed: 0 };
  return { player: { ...player, vitals: { ...player.vitals, health: player.vitals.health + healed } }, healed };
}
