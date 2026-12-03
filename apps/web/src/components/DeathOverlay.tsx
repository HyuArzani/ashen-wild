'use client';

import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './DeathOverlay.module.css';

/** Death is a setback, not a reset (02 §11). Shown while the player is dead. */
export function DeathOverlay({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const respawnIn = hud.respawnIn;
  if (respawnIn === null) return null;
  const ready = respawnIn <= 0;
  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="You fell">
      <div className={styles.panel}>
        <h2 className={styles.title}>You fell in the Ashen Wilds.</h2>
        <p className={styles.text}>Your dropped supplies are marked on the map.</p>
        <p className={styles.text} data-testid="respawn-text">
          The world keeps going while you rest. You will wake at {hud.respawnText}.
        </p>
        <button type="button" className={styles.button} disabled={!ready} onClick={() => runtime.submit({ type: 'respawn' })}>
          {ready ? 'Respawn' : `Respawn in ${Math.ceil(respawnIn)}s`}
        </button>
      </div>
    </div>
  );
}
