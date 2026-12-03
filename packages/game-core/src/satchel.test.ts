import { describe, expect, it } from 'vitest';
import { SATCHEL_SLOTS, SatchelSlotsSchema, emptySatchelSlots, isPackable, packBlockReason } from './satchel';

const item = (over: Partial<Parameters<typeof isPackable>[0] & object> = {}) => ({ id: 'wood_log', category: 'resource', bound: false, placesStructure: undefined, ...over });

describe('satchel rules', () => {
  it('packs resources, tools, weapons, armor and consumables', () => {
    for (const category of ['resource', 'food', 'ingredient', 'crafting', 'rare', 'tool', 'weapon', 'armor', 'consumable']) expect(isPackable(item({ category }))).toBe(true);
  });
  it('refuses kits, relics, warden_heart, bound and unknown items, naming the reason', () => {
    expect(packBlockReason(item({ id: 'campfire_kit', category: 'kit', placesStructure: 'campfire' }))).toBe('kit');
    expect(packBlockReason(item({ category: 'resource', placesStructure: 'campfire' }))).toBe('kit');
    expect(packBlockReason(item({ id: 'storm_relic', category: 'relic' }))).toBe('relic');
    expect(packBlockReason(item({ id: 'warden_heart', category: 'rare' }))).toBe('warden_heart');
    expect(packBlockReason(item({ bound: true }))).toBe('bound');
    expect(packBlockReason(undefined)).toBe('unknown_item');
  });
  it('has four slots and carries durability and extra stack fields', () => {
    expect(emptySatchelSlots()).toHaveLength(SATCHEL_SLOTS);
    const slots = emptySatchelSlots();
    slots[1] = { itemId: 'reinforced_axe', quantity: 1, durability: 37 };
    expect(SatchelSlotsSchema.parse(slots)[1]).toEqual({ itemId: 'reinforced_axe', quantity: 1, durability: 37 });
    expect(SatchelSlotsSchema.safeParse(slots.slice(0, 3)).success).toBe(false);
  });
});
