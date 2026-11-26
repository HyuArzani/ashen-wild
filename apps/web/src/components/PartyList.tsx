'use client';

import { CHARACTER_BY_ID, type CharacterId } from '@ashen/game-data';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './PartyList.module.css';

const characterName = (id: string): string => (id in CHARACTER_BY_ID ? CHARACTER_BY_ID[id as CharacterId].name : id);

/** Compact list of the other expedition members: name, character and a text health / offline marker. */
export function PartyList({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const conn = useStore(runtime.connection);
  if (conn.mode !== 'online' || hud.party.length === 0) return null;
  return (
    <ul className={styles.list} aria-label="Party">
      {hud.party.map((m) => {
        const marker = !m.online ? 'offline' : m.lifeState === 'alive' ? `${m.health} hp` : 'down';
        const tone = !m.online ? styles.offline : m.lifeState === 'alive' ? styles.alive : styles.down;
        return (
          <li key={m.playerId} className={`${styles.member} ${tone}`}>
            <span className={styles.name}>{m.displayName}</span>
            <span className={styles.character}>{characterName(m.characterId)}</span>
            <span className={styles.marker}>{marker}</span>
          </li>
        );
      })}
    </ul>
  );
}
