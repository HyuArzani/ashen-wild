'use client';

import type { CharacterId } from '@ashen/game-data';
import { CharacterPicker } from './CharacterPicker';
import styles from '../app/page.module.css';

interface Props {
  displayName: string;
  characterId: CharacterId;
  onDisplayName(name: string): void;
  onCharacter(id: CharacterId): void;
}

/** Who you are: display name and the character a first join to a new world starts from. Persisted via PATCH /me by the parent. */
export function ExpeditionMemberCard({ displayName, characterId, onDisplayName, onCharacter }: Props) {
  return (
    <fieldset className={styles.member}>
      <legend className={styles.legend}>Expedition member</legend>
      <label className={styles.field}>
        <span className={styles.label}>Display name</span>
        <input className={styles.input} value={displayName} maxLength={24} autoComplete="nickname" placeholder="Wanderer" onChange={(e) => onDisplayName(e.target.value)} />
      </label>
      <CharacterPicker characterId={characterId} onCharacter={onCharacter} />
    </fieldset>
  );
}
