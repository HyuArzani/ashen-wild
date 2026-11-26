import type { SimContent, SkillInfo } from './sim/content';
import type { SimPlayer } from './sim/state';

/** Character skill progression (02 §B, 05 §11): three starter nodes, bought with milestone skill points. */

export type SkillRejectReason = 'INVALID_TARGET' | 'INSUFFICIENT_SKILL_POINTS';

export function unlockSkill(player: SimPlayer, skill: SkillInfo | undefined): { ok: true; player: SimPlayer } | { ok: false; reason: SkillRejectReason } {
  if (!skill || skill.characterId !== player.characterId || player.unlockedSkillIds.includes(skill.id)) return { ok: false, reason: 'INVALID_TARGET' };
  if (player.skillPoints < skill.cost) return { ok: false, reason: 'INSUFFICIENT_SKILL_POINTS' };
  return { ok: true, player: { ...player, skillPoints: player.skillPoints - skill.cost, unlockedSkillIds: [...player.unlockedSkillIds, skill.id] } };
}

export interface SkillModifiers {
  /** Multiplier for harvest speed on nodes carrying any of the given tags (stacks multiplicatively). */
  harvestSpeed: (nodeTags: readonly string[]) => number;
  healingItemMultiplier: number;
  activeDurationMultiplier: number;
  durabilityPreserveChance: number;
  revealNodes: { nodeTags: readonly string[]; radiusUnits: number }[];
}

export function skillModifiers(player: Pick<SimPlayer, 'unlockedSkillIds'>, content: Pick<SimContent, 'skill'>): SkillModifiers {
  const skills = player.unlockedSkillIds.map((id) => content.skill(id)).filter((s): s is SkillInfo => s !== undefined);
  const speed = skills.flatMap((s) => (s.effect.kind === 'harvest_speed' ? [s.effect] : []));
  let healing = 1;
  let duration = 1;
  let preserve = 0;
  const reveal: SkillModifiers['revealNodes'] = [];
  for (const s of skills) {
    const e = s.effect;
    if (e.kind === 'healing_item_effect') healing *= e.multiplier;
    else if (e.kind === 'active_duration') duration *= e.multiplier;
    else if (e.kind === 'durability_preserve_chance') preserve = 1 - (1 - preserve) * (1 - e.chance);
    else if (e.kind === 'reveal_nodes') reveal.push({ nodeTags: e.nodeTags, radiusUnits: e.radiusUnits });
  }
  return {
    harvestSpeed: (tags) => speed.reduce((m, e) => (tags.includes(e.resourceTag) ? m * e.multiplier : m), 1),
    healingItemMultiplier: healing,
    activeDurationMultiplier: duration,
    durabilityPreserveChance: preserve,
    revealNodes: reveal,
  };
}
