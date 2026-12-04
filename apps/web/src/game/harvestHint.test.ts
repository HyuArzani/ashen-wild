import { describe, expect, it } from 'vitest';
import type { Inventory } from '@ashen/game-core';
import { content } from './content';
import { missingToolText } from './harvestHint';

const inv = (...ids: string[]): Inventory => ({ slots: ids.map((itemId) => ({ itemId, quantity: 1, durability: 50 })), hotbar: [] });
const lookup = (id: string) => content.item(id);

describe('missingToolText', () => {
  it('asks for a better pickaxe when the player has only a tier-1 one', () => {
    expect(missingToolText({ kind: 'pickaxe', tier: 2 }, inv('stone_pickaxe'), lookup)).toBe('Needs a better pickaxe (tier 2)');
  });
  it('asks for the tier when the player has no pickaxe at all', () => {
    expect(missingToolText({ kind: 'pickaxe', tier: 2 }, inv(), lookup)).toBe('Needs a tier 2 pickaxe');
  });
  it('keeps the plain wording for a tier-1 requirement', () => {
    expect(missingToolText({ kind: 'pickaxe', tier: 1 }, inv(), lookup)).toBe('Needs a pickaxe');
  });
  it('falls back when the node needs no tool', () => {
    expect(missingToolText(null, inv(), lookup)).toBe('Missing tool');
  });
});
