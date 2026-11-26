'use client';

import { useEffect } from 'react';
import { CHARACTER_BY_ID, SKILL_NODE_BY_ID, type CharacterId } from '@ashen/game-data';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './SkillsPanel.module.css';

/** Three starter nodes per character (05 §11), bought with milestone skill points. */
export function SkillsPanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleSkills();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);
  const character = CHARACTER_BY_ID[hud.characterId as CharacterId];
  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Skills">
      <div className={styles.panel}>
        <header className={styles.header}>
          <div>
            <h2 className={styles.title}>{character?.name ?? 'Skills'}</h2>
            <p className={styles.subtitle}>
              {character?.title} · <strong>{hud.skillPoints}</strong> skill point{hud.skillPoints === 1 ? '' : 's'}
            </p>
          </div>
          <button type="button" className={styles.close} onClick={runtime.toggleSkills}>
            Close
          </button>
        </header>
        {character && (
          <section className={styles.traits}>
            <p>
              <strong>Passive · {character.passive.name}.</strong> {character.passive.description}
            </p>
            <p>
              <strong>Ability (Q) · {character.active.name}.</strong> {character.active.description}
            </p>
          </section>
        )}
        <ul className={styles.list}>
          {hud.skills.map((s) => {
            const node = SKILL_NODE_BY_ID[s.skillNodeId];
            const state = s.unlocked ? 'Learned' : s.affordable ? `Learn (${node.cost} SP)` : `Needs ${node.cost} SP`;
            return (
              <li key={s.skillNodeId} className={`${styles.row} ${s.unlocked ? styles.learned : ''}`} aria-label={`${node.name}, ${state}`}>
                <div className={styles.text}>
                  <span className={styles.name}>{node.name}</span>
                  <span className={styles.desc}>{node.description}</span>
                </div>
                <button type="button" className={styles.button} disabled={s.unlocked || !s.affordable} onClick={() => runtime.submit({ type: 'skill:unlock', skillNodeId: s.skillNodeId })}>
                  {state}
                </button>
              </li>
            );
          })}
        </ul>
        <p className={styles.hint}>Skill points come from milestones: first gather, first craft, campfire, first night, first kill, the raft and the second island.</p>
      </div>
    </div>
  );
}
