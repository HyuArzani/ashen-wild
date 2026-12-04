import { HAZARD_BY_ID, ITEM_BY_ID, type HazardId } from '@ashen/game-data';

/**
 * Status chips for the local player (M13, 05 §9). Pure derivation from the
 * fields the server sends on `self`: nothing here decides whether a status
 * applies. Every chip carries an icon and words (and a time for the timed
 * ones), so status is never shown by colour alone (02 §15).
 */

export interface StatusSource {
  poisonWardUntil?: number;
  warmthUntil?: number;
  poisoned?: boolean;
  chilled?: boolean;
  /** M14 boss afflictions (world seconds; 0 or absent = off). */
  slowUntil?: number;
  slowFraction?: number;
  poisonUntil?: number;
  poisonPerSecond?: number;
  burnUntil?: number;
  burnPerSecond?: number;
}

export type StatusChipId = 'poisoned' | 'chilled' | 'poison_ward' | 'warmth' | 'slowed' | 'poison_dot' | 'burning';

export interface StatusChip {
  id: StatusChipId;
  kind: 'buff' | 'debuff';
  /** Key into STATUS_ICON_URL. */
  icon: 'poisoned' | 'cold' | 'warded' | 'warm' | 'slowed' | 'burning';
  label: string;
  /** Whole seconds left for timed buffs, else null. */
  remainingSeconds: number | null;
  /** The chip text: label plus time. */
  text: string;
  /** What it means and the counter, for a title attribute and assistive tech. */
  detail: string;
}

/** "1:05" for 65 s; rounds up so a status never reads 0:00 while still active. */
export function formatRemaining(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Debuffs first, then buffs; timed buffs show the time left against `worldSeconds`. */
export function statusChips(p: StatusSource, worldSeconds: number): StatusChip[] {
  const chips: StatusChip[] = [];
  if (p.poisoned === true) {
    chips.push({ id: 'poisoned', kind: 'debuff', icon: 'poisoned', label: 'Poisoned', remainingSeconds: null, text: 'Poisoned', detail: `You are standing in poison. Step out, or drink ${counterName('poison_pool')}.` });
  }
  if (p.chilled === true) {
    chips.push({ id: 'chilled', kind: 'debuff', icon: 'cold', label: 'Cold', remainingSeconds: null, text: 'Cold', detail: `The cold drains hunger faster. Stand by a campfire or eat ${counterName('cold')}.` });
  }
  const slow = (p.slowUntil ?? 0) - worldSeconds;
  if (slow > 0) {
    const pct = Math.round((p.slowFraction ?? 0) * 100);
    chips.push({ id: 'slowed', kind: 'debuff', icon: 'slowed', label: 'Slowed', remainingSeconds: Math.ceil(slow), text: `Slowed ${pct > 0 ? `${pct}% ` : ''}${formatRemaining(slow)}`, detail: `You move ${pct > 0 ? `${pct}% ` : ''}slower until it wears off.` });
  }
  const poison = (p.poisonUntil ?? 0) - worldSeconds;
  if (poison > 0 && p.poisoned !== true) {
    const dps = p.poisonPerSecond ?? 0;
    chips.push({ id: 'poison_dot', kind: 'debuff', icon: 'poisoned', label: 'Poisoned', remainingSeconds: Math.ceil(poison), text: `Poisoned ${formatRemaining(poison)}`, detail: `Poison hurts you${dps > 0 ? ` for ${dps} a second` : ''} until it wears off.` });
  }
  const burn = (p.burnUntil ?? 0) - worldSeconds;
  if (burn > 0) {
    const dps = p.burnPerSecond ?? 0;
    chips.push({ id: 'burning', kind: 'debuff', icon: 'burning', label: 'Burning', remainingSeconds: Math.ceil(burn), text: `Burning ${formatRemaining(burn)}`, detail: `Fire hurts you${dps > 0 ? ` for ${dps} a second` : ''} until it burns out.` });
  }
  const ward = (p.poisonWardUntil ?? 0) - worldSeconds;
  if (ward > 0) {
    const remaining = Math.ceil(ward);
    chips.push({ id: 'poison_ward', kind: 'buff', icon: 'warded', label: 'Warded', remainingSeconds: remaining, text: `Warded ${formatRemaining(ward)}`, detail: 'Poison pools cannot hurt you.' });
  }
  const warm = (p.warmthUntil ?? 0) - worldSeconds;
  if (warm > 0) {
    const remaining = Math.ceil(warm);
    chips.push({ id: 'warmth', kind: 'buff', icon: 'warm', label: 'Warm', remainingSeconds: remaining, text: `Warm ${formatRemaining(warm)}`, detail: 'The island cold does not drain you.' });
  }
  return chips;
}

/** Stable signature so the HUD only re-renders its chips when the visible text changes. */
export const chipSignature = (chips: readonly StatusChip[]): string => chips.map((c) => c.text).join('|');

function counterName(hazardId: HazardId): string {
  const def = HAZARD_BY_ID[hazardId];
  const id = def.kind === 'vent' ? null : def.counterItemId;
  return id ? `a ${ITEM_BY_ID[id].name}` : 'the counter';
}

/** Toast for `player:status`. Active shows the time left; inactive says it wore off. */
export function statusToast(status: 'poison_ward' | 'warmth', active: boolean, untilWorldSeconds: number, nowWorldSeconds: number): string {
  const name = status === 'poison_ward' ? 'Poison ward' : 'Warmth';
  if (!active) return `${name} wore off.`;
  return `${name} for ${formatRemaining(untilWorldSeconds - nowWorldSeconds)}.`;
}

/** Toast for `player:affliction` (self only). Ending is silent: the chip just goes. */
export function afflictionToast(status: 'slow' | 'poison' | 'burn', magnitude: number): string {
  if (status === 'slow') return `Slowed${magnitude > 0 ? ` by ${Math.round(magnitude * 100)}%` : ''}.`;
  if (status === 'poison') return 'Poisoned. Get out of the pool.';
  return 'Burning. Step off the flames.';
}

/** Hazard hint copy, built from the catalogue so item names never drift. One toast per hazard, the first time it hurts or bites. */
export function hazardHint(hazardId: HazardId): string {
  switch (hazardId) {
    case 'poison_pool':
      return `That water is poison. Drink ${counterName('poison_pool')} to ward it off for a while.`;
    case 'heat_vent':
      return 'Heat vents burst on a beat. Watch the ring fill, then step out before it bursts.';
    case 'cold':
      return `The cold drains your hunger faster away from firelight. Stay by a campfire or eat ${counterName('cold')}.`;
  }
}

const HINT_KEY = 'ashen.hazardHints';

/** Returns the hint to show now (and records it), or null when this hazard was already explained. */
export function takeHazardHint(seen: Set<string>, hazardId: string): string | null {
  if (seen.has(hazardId)) return null;
  if (hazardId !== 'poison_pool' && hazardId !== 'heat_vent' && hazardId !== 'cold') return null;
  seen.add(hazardId);
  return hazardHint(hazardId);
}

export function loadSeenHints(storage: Pick<Storage, 'getItem'> | undefined): Set<string> {
  try {
    const raw = storage?.getItem(HINT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveSeenHints(storage: Pick<Storage, 'setItem'> | undefined, seen: ReadonlySet<string>): void {
  try {
    storage?.setItem(HINT_KEY, JSON.stringify([...seen]));
  } catch {
    // storage unavailable: the in-memory set still keeps it to once per visit
  }
}

/** A dead player shows no status chips (the death overlay owns the screen); they come back with the respawn. */
export const visibleChips = <T>(chips: readonly T[], alive: boolean): readonly T[] => (alive ? chips : []);
