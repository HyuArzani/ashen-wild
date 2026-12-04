'use client';

import type { GameRuntime, Toast } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './Toasts.module.css';

const MARK: Readonly<Record<Toast['kind'], string>> = { pickup: '+', info: '·', warn: '!' };

/** Pickup, rejection and tool feedback (02 §14). Markers, not colour alone, carry meaning. */
export function Toasts({ runtime }: { runtime: GameRuntime }) {
  const ui = useStore(runtime.ui);
  return (
    <div className={styles.stack} role="status" aria-live="polite" aria-label="Notifications">
      {ui.toasts.map((t) => (
        <div key={t.id} className={`${styles.toast} ${styles[t.kind]}`}>
          <span className={styles.mark} aria-hidden="true">
            {MARK[t.kind]}
          </span>
          <span>{t.text}{t.count && t.count > 1 ? ` x${t.count}` : ''}</span>
        </div>
      ))}
    </div>
  );
}
