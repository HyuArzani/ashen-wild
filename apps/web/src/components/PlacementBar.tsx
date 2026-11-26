'use client';

import { STRUCTURE_BY_ID } from '@ashen/game-data';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './PlacementBar.module.css';

/** Ghost-placement controls (02 §9): rotate in 90° steps, confirm only when the server-side rules say valid. */
export function PlacementBar({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const placing = hud.placing;
  if (!placing) return null;
  const name = STRUCTURE_BY_ID[placing.structureId].name;
  return (
    <div className={styles.bar} role="group" aria-label={`Placing ${name}`}>
      <div className={styles.status}>
        <span className={styles.name}>{name}</span>
        <span className={`${styles.state} ${placing.valid ? styles.valid : styles.invalid}`} role="status">
          {placing.valid ? '✓ Valid placement' : `✕ ${placing.reason ?? 'Invalid placement'}`}
        </span>
        <span className={styles.rotation}>{placing.rotation}°</span>
      </div>
      <div className={styles.buttons}>
        <button type="button" className={styles.button} onClick={() => runtime.submit({ type: 'place:rotate' })}>
          Rotate
        </button>
        <button type="button" className={`${styles.button} ${styles.primary}`} disabled={!placing.valid} onClick={() => runtime.submit({ type: 'place:confirm' })}>
          Place
        </button>
        <button type="button" className={`${styles.button} ${styles.cancel}`} onClick={() => runtime.submit({ type: 'place:cancel' })}>
          Cancel
        </button>
      </div>
      <p className={styles.hint}>Move to position · R rotate · Enter place · Esc cancel</p>
    </div>
  );
}
