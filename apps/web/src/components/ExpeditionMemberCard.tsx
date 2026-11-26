'use client';

import { useRef, type KeyboardEvent } from 'react';
import { CHARACTER_BY_ID, CHARACTER_IDS, type CharacterId } from '@ashen/game-data';
import styles from '../app/page.module.css';

interface Props {
  displayName: string;
  characterId: CharacterId;
  onDisplayName(name: string): void;
  onCharacter(id: CharacterId): void;
}

/** Shared by every lobby path: who you are and which character you bring. Persisted via identity.ts by the parent. */
export function ExpeditionMemberCard({ displayName, characterId, onDisplayName, onCharacter }: Props) {
  const selected = CHARACTER_BY_ID[characterId];
  const radios = useRef<(HTMLButtonElement | null)[]>([]);

  // Radio group semantics: arrows / Home / End move selection and focus; the active option is the only tab stop.
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = CHARACTER_IDS.length - 1;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (index === last ? 0 : index + 1) : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (index === 0 ? last : index - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (next === null) return;
    e.preventDefault();
    const id = CHARACTER_IDS[next];
    if (id) onCharacter(id);
    radios.current[next]?.focus();
  };
  return (
    <fieldset className={styles.member}>
      <legend className={styles.legend}>Expedition member</legend>
      <label className={styles.field}>
        <span className={styles.label}>Display name</span>
        <input className={styles.input} value={displayName} maxLength={24} autoComplete="nickname" placeholder="Wanderer" onChange={(e) => onDisplayName(e.target.value)} />
      </label>
      <div className={styles.field} role="radiogroup" aria-label="Character">
        <span className={styles.label}>Character</span>
        <div className={styles.characters}>
          {CHARACTER_IDS.map((id, index) => {
            const c = CHARACTER_BY_ID[id];
            const active = id === characterId;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={active}
                tabIndex={active ? 0 : -1}
                ref={(el) => {
                  radios.current[index] = el;
                }}
                onKeyDown={(e) => onKey(e, index)}
                className={`${styles.characterCard} ${active ? styles.characterActive : ''}`}
                onClick={() => onCharacter(id)}
              >
                <span className={styles.characterName}>{c.name}</span>
                <span className={styles.characterTitle}>{c.title}</span>
              </button>
            );
          })}
        </div>
        <dl className={styles.characterDetail}>
          <div>
            <dt>Passive · {selected.passive.name}</dt>
            <dd>{selected.passive.description}</dd>
          </div>
          <div>
            <dt>
              Active · {selected.active.name} ({selected.active.cooldownSeconds}s cooldown)
            </dt>
            <dd>{selected.active.description}</dd>
          </div>
        </dl>
      </div>
    </fieldset>
  );
}
