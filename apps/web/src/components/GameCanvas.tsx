'use client';

import { useEffect, useRef } from 'react';
import type Phaser from 'phaser';
import type { GameRuntime } from '../game/runtime';
import type { GameSession } from '../game/session';
import styles from './GameCanvas.module.css';

interface Props {
  runtime: GameRuntime;
  session: GameSession;
}

/**
 * Mounts Phaser into a div after hydration. Phaser touches `window` at import
 * time, so the module is imported inside the effect, never at render.
 */
export function GameCanvas({ runtime, session }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let game: Phaser.Game | null = null;
    let cancelled = false;
    void import('../game/createGame')
      .then(({ createGame }) => {
        if (cancelled) return;
        game = createGame({ parent: host, runtime, session });
      })
      .catch((err: unknown) => {
        runtime.ui.set((u) => ({ ...u, error: err instanceof Error ? err.message : 'Failed to start the game engine.' }));
      });
    return () => {
      cancelled = true;
      game?.destroy(true);
      game = null;
    };
  }, [runtime, session]);

  return <div ref={hostRef} className={styles.host} aria-label="Game world" role="application" />;
}
