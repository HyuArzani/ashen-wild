import { describe, expect, it } from 'vitest';
import type { Inventory } from '@ashen/game-core';
import { gatePrompt, gateProgress, gateSockets, relicToDeliver } from './gate';

const gate = { requiredRelicIds: ['relic_thorn', 'relic_verdant', 'relic_mire'], deliveredRelicIds: ['relic_thorn'], open: false };
const inv = (items: (string | null)[]): Inventory => ({
  slots: items.map((itemId) => (itemId ? { itemId: itemId as never, quantity: 1 } : null)),
  hotbar: items.map((_, i) => i),
});

describe('gate sockets', () => {
  it('always yields four, dimming the ones the world does not need', () => {
    const s = gateSockets(gate);
    expect(s.map((x) => x.state)).toEqual(['delivered', 'waiting', 'waiting', 'unused']);
    expect(s[0]?.label).toBe('Thorn Relic, delivered');
    expect(gateProgress(gate)).toEqual({ delivered: 1, required: 3 });
  });
});

describe('relic offer', () => {
  it('offers a needed relic from the hotbar, preferring the selected slot', () => {
    expect(relicToDeliver(inv([null, 'relic_verdant', 'relic_mire']), 2, gate)).toEqual({ hotbarSlot: 2, itemId: 'relic_mire' });
    expect(relicToDeliver(inv([null, 'relic_verdant', 'relic_mire']), 0, gate)).toEqual({ hotbarSlot: 1, itemId: 'relic_verdant' });
  });

  it('offers nothing for a delivered relic, a stranger, the Warden heart or an open gate', () => {
    expect(relicToDeliver(inv(['relic_thorn']), 0, gate)).toBeNull();
    expect(relicToDeliver(inv(['relic_ember']), 0, gate)).toBeNull();
    expect(relicToDeliver(inv(['warden_heart']), 0, gate)).toBeNull();
    expect(relicToDeliver(inv(['relic_verdant']), 0, { ...gate, open: true })).toBeNull();
  });

  it('words the prompt for each state', () => {
    expect(gatePrompt(gate, { hotbarSlot: 1, itemId: 'relic_verdant' }).name).toContain('Verdant Relic');
    expect(gatePrompt(gate, null).blocked).toContain('hotbar');
    expect(gatePrompt({ ...gate, open: true }, null).blocked).toBe('The way is open');
    expect(gatePrompt(null, null).blocked).toBeNull();
  });
});
