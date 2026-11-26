'use client';

import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './NightVignette.module.css';

/**
 * Night atmosphere (03 §11): layered fog and a controlled vignette that
 * never hides the centre of the screen, so telegraphs stay readable.
 */
export function NightVignette({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const dark = Math.min(1, Math.max(0, 1 - hud.light));
  if (dark <= 0) return null;
  return (
    <div className={styles.layer} aria-hidden="true">
      <div className={styles.dim} style={{ opacity: dark * 0.35 }} />
      <div className={styles.vignette} style={{ opacity: dark * 0.75 }} />
    </div>
  );
}
