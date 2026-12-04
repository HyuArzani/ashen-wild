import type { FinalGateView, Inventory } from '@ashen/game-core';
import { ITEM_BY_ID, RELIC_ITEM_IDS } from '@ashen/game-data';

/**
 * Final Gate client logic (M14, 05 §15). The art always draws four sockets; a world with fewer islands needs fewer, and the
 * rest are dimmed. Delivery is a server command: this only decides what to offer and how to word a refusal.
 */

export const GATE_SOCKET_COUNT = 4;

/** Socket centres in display units on the 96x128 gate art (art handoff M14), left to right. */
export const GATE_SOCKET_POSITIONS: readonly { x: number; y: number }[] = [
  { x: 33.5, y: 27.5 },
  { x: 43.25, y: 27.5 },
  { x: 52.75, y: 27.5 },
  { x: 62.5, y: 27.5 },
];

export type SocketState = 'delivered' | 'waiting' | 'unused';

export interface GateSocket {
  index: number;
  state: SocketState;
  /** The relic this socket is for (plan order); null for an unused socket. */
  relicId: string | null;
  /** Words for assistive tech and the map panel, e.g. "Thorn Relic, delivered". */
  label: string;
}

const isRelic = (id: string): boolean => (RELIC_ITEM_IDS as readonly string[]).includes(id);

export function relicName(itemId: string): string {
  return Object.prototype.hasOwnProperty.call(ITEM_BY_ID, itemId) ? ITEM_BY_ID[itemId as keyof typeof ITEM_BY_ID].name : itemId;
}

export function gateSockets(gate: Pick<FinalGateView, 'requiredRelicIds' | 'deliveredRelicIds'>): GateSocket[] {
  return Array.from({ length: GATE_SOCKET_COUNT }, (_, index): GateSocket => {
    const relicId = gate.requiredRelicIds[index] ?? null;
    if (relicId === null) return { index, state: 'unused', relicId, label: 'Unused socket' };
    const delivered = gate.deliveredRelicIds.includes(relicId);
    return { index, state: delivered ? 'delivered' : 'waiting', relicId, label: `${relicName(relicId)}, ${delivered ? 'delivered' : 'missing'}` };
  });
}

export function gateProgress(gate: Pick<FinalGateView, 'requiredRelicIds' | 'deliveredRelicIds'>): { delivered: number; required: number } {
  return { delivered: gate.requiredRelicIds.filter((r) => gate.deliveredRelicIds.includes(r)).length, required: gate.requiredRelicIds.length };
}

export interface GateOffer {
  hotbarSlot: number;
  itemId: string;
}

/** The relic to offer: the selected hotbar slot when it holds a needed relic, else the first needed relic in the hotbar. Null when none. */
export function relicToDeliver(inventory: Inventory, activeHotbar: number, gate: Pick<FinalGateView, 'requiredRelicIds' | 'deliveredRelicIds' | 'open'>): GateOffer | null {
  if (gate.open) return null;
  const needed = (id: string): boolean => isRelic(id) && gate.requiredRelicIds.includes(id) && !gate.deliveredRelicIds.includes(id);
  const at = (slot: number): GateOffer | null => {
    const index = inventory.hotbar[slot];
    const stack = index === null || index === undefined ? null : inventory.slots[index];
    return stack && needed(stack.itemId) ? { hotbarSlot: slot, itemId: stack.itemId } : null;
  };
  const active = at(activeHotbar);
  if (active) return active;
  for (let slot = 0; slot < inventory.hotbar.length; slot += 1) {
    const found = at(slot);
    if (found) return found;
  }
  return null;
}

/** Prompt line at the gate. `blocked` is set when there is nothing to do (the prompt then reads as information). */
export function gatePrompt(gate: Pick<FinalGateView, 'requiredRelicIds' | 'deliveredRelicIds' | 'open'> | null, offer: GateOffer | null): { name: string; blocked: string | null } {
  if (!gate) return { name: 'Examine Final Gate', blocked: null };
  if (gate.open) return { name: 'Final Gate', blocked: 'The way is open' };
  const { delivered, required } = gateProgress(gate);
  if (offer) return { name: `Place ${relicName(offer.itemId)} in the gate`, blocked: null };
  return { name: `Final Gate (${delivered} of ${required} relics)`, blocked: 'Put a guardian relic in your hotbar' };
}

export const GATE_REJECT_TEXT: Readonly<Record<string, string>> = {
  NOT_A_RELIC: 'That is not a guardian relic.',
  RELIC_NOT_REQUIRED: 'The gate does not ask for that relic.',
  RELIC_ALREADY_DELIVERED: 'That relic is already in its socket.',
  GATE_ALREADY_OPEN: 'The gate is already open.',
};

export const deliveredText = (itemId: string, delivered: readonly string[], required: readonly string[]): string => {
  const done = required.filter((r) => delivered.includes(r)).length;
  return `${relicName(itemId)} set in the gate (${done} of ${required.length}).`;
};
