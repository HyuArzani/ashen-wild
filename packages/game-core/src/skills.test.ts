import { describe, expect, it } from 'vitest';
import { createInventory } from './inventory';
import type { SkillInfo } from './sim/content';
import type { SimPlayer } from './sim/state';
import { skillModifiers, unlockSkill } from './skills';

const SKILLS: Record<string, SkillInfo> = {
  chop: { id: 'chop', characterId: 'rowan', cost: 1, effect: { kind: 'harvest_speed', resourceTag: 'tree', multiplier: 1.05 } },
  hands: { id: 'hands', characterId: 'rowan', cost: 1, effect: { kind: 'durability_preserve_chance', chance: 0.1 } },
  sense: { id: 'sense', characterId: 'rowan', cost: 1, effect: { kind: 'reveal_nodes', nodeTags: ['wood'], radiusUnits: 320 } },
  remedies: { id: 'remedies', characterId: 'mira', cost: 1, effect: { kind: 'healing_item_effect', multiplier: 1.05 } },
};
const content = { skill: (id: string) => SKILLS[id] };

function rowan(points = 2): SimPlayer {
  return {
    id: 'p', userId: 'u', characterId: 'rowan', displayName: 'R', islandId: 'i', position: { x: 0, y: 0 }, facing: 's',
    vitals: { health: 100, hunger: 100, stamina: 100 }, lifeState: 'alive', inventory: createInventory(), equipment: { main_hand: null, body: null },
    unlockedRecipeIds: [], unlockedSkillIds: [], skillPoints: points, respawnPoint: { islandId: 'i', position: { x: 0, y: 0 } }, checkpoint: { islandId: 'i', kind: 'spawn', entityId: null }, deathCacheIds: [],
    milestoneIds: [], discoveredItemIds: [], discoveredPoiIds: [], attackReadyAt: 0, dodgeUntil: 0, invulnerableUntil: 0, abilityReadyAt: 0, quickHarvestUntil: 0,
    gather: null, respawnAt: null, starvingSeconds: 0, lastDamagedAt: 0,
  };
}

describe('skills', () => {
  it('spends points on own-character nodes only, once each', () => {
    const r1 = unlockSkill(rowan(), SKILLS.chop);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    expect(r1.player.skillPoints).toBe(1);
    expect(unlockSkill(r1.player, SKILLS.chop)).toEqual({ ok: false, reason: 'INVALID_TARGET' });
    expect(unlockSkill(r1.player, SKILLS.remedies)).toEqual({ ok: false, reason: 'INVALID_TARGET' });
    expect(unlockSkill(r1.player, undefined)).toEqual({ ok: false, reason: 'INVALID_TARGET' });
    expect(unlockSkill(rowan(0), SKILLS.hands)).toEqual({ ok: false, reason: 'INSUFFICIENT_SKILL_POINTS' });
  });

  it('derives modifiers from unlocked nodes', () => {
    const p = { ...rowan(), unlockedSkillIds: ['chop', 'hands', 'sense', 'missing'] };
    const m = skillModifiers(p, content);
    expect(m.harvestSpeed(['tree', 'wood'])).toBeCloseTo(1.05);
    expect(m.harvestSpeed(['rock'])).toBe(1);
    expect(m.durabilityPreserveChance).toBeCloseTo(0.1);
    expect(m.revealNodes).toEqual([{ nodeTags: ['wood'], radiusUnits: 320 }]);
    expect(m.healingItemMultiplier).toBe(1);
    expect(skillModifiers(rowan(), content).revealNodes).toEqual([]);
  });
});
