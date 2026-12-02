'use client';

import { useEffect, useState } from 'react';
import type { GameRuntime } from '../game/runtime';
import { useStore } from '../lib/store';
import styles from './ConnectionBanner.module.css';

const STATUS_TEXT = { offline: 'Offline', connecting: 'Connecting…', connected: 'Online', reconnecting: 'Reconnecting…', lost: 'Connection lost' } as const;

/** Compact online status: join code with copy, ping, and the reconnecting / lost states. Hidden for local play. */
export function ConnectionBanner({ runtime }: { runtime: GameRuntime }) {
  const conn = useStore(runtime.connection);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  if (conn.mode !== 'online') return null;

  const copy = (): void => {
    if (!conn.joinCode) return;
    void navigator.clipboard?.writeText(conn.joinCode).then(
      () => setCopied(true),
      () => runtime.toast('Could not copy; the code is shown above', 'warn'),
    );
  };

  const tone = conn.status === 'connected' ? styles.ok : conn.status === 'lost' ? styles.bad : styles.warn;

  return (
    <div className={`${styles.banner} ${tone}`} role="status" aria-live="polite">
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.status}>{STATUS_TEXT[conn.status]}</span>
      {conn.joinCode && conn.status !== 'lost' && (
        <>
          <span className={styles.code}>
            Share code <strong>{conn.joinCode}</strong>
          </span>
          <button type="button" className={styles.copy} onClick={copy} aria-label={`Copy join code ${conn.joinCode}`}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </>
      )}
      {conn.status === 'connected' && conn.pingMs !== null && <span className={styles.ping}>{conn.pingMs} ms</span>}
      {conn.status === 'connected' && conn.pending > 0 && <span className={styles.ping}>{conn.pending} pending</span>}
      {conn.status === 'reconnecting' && conn.message && <span className={styles.message}>{conn.message}</span>}
      {conn.status === 'lost' && (
        <>
          {conn.message && <span className={styles.message}>{conn.message}</span>}
          {conn.canTakeOver && (
            <button type="button" className={styles.copy} onClick={() => runtime.takeOver?.()}>
              Play here instead
            </button>
          )}
          <a className={styles.copy} href="/home">
            Back to menu
          </a>
        </>
      )}
    </div>
  );
}
