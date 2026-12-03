'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SATCHEL_SLOTS } from '@ashen/game-core';
import type { Satchel } from '@ashen/protocol';
import { satchelIsEmpty } from '../game/satchel';
import { satchelApi } from '../lib/satchelApi';
import { SatchelIcon, SatchelSlotCell } from './SatchelSlotCell';
import styles from './DirectorySatchel.module.css';

type Load = { status: 'loading' } | { status: 'ready'; satchel: Satchel } | { status: 'error'; message: string };

/** The account satchel as a compact strip above the directory tabs (02 §18): fixed height in every state so nothing below it moves. Refreshes whenever the page regains focus. */
export function DirectorySatchel() {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const alive = useRef(true);

  const refresh = useCallback(async (): Promise<void> => {
    const result = await satchelApi.me();
    if (!alive.current) return;
    setLoad((prev) => (result.ok ? { status: 'ready', satchel: result.satchel } : prev.status === 'ready' ? prev : { status: 'error', message: result.message }));
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      alive.current = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, [refresh]);

  const slots = load.status === 'ready' ? load.satchel.slots : null;
  const empty = slots !== null && satchelIsEmpty(slots);
  const packed = slots ? slots.filter((s) => s !== null).length : 0;

  return (
    <section className={styles.strip} aria-label="Satchel" aria-busy={load.status === 'loading'} data-testid="directory-satchel">
      <span className={styles.label}>
        <SatchelIcon file="satchel_small" size={16} />
        Satchel
      </span>
      {/* always four frames, so the strip is the same size while loading or after an error */}
      <ul className={styles.slots} aria-label="Satchel slots" aria-hidden={slots ? undefined : true}>
        {Array.from({ length: SATCHEL_SLOTS }, (_, i) => {
          const stack = slots?.[i] ?? null;
          return (
            <li key={i}>
              <SatchelSlotCell index={i} stack={stack} view={stack ? 'filled' : 'empty'} size={40} />
            </li>
          );
        })}
      </ul>
      <span className={styles.status} role="status" aria-live="polite" data-testid="directory-satchel-status">
        {load.status === 'loading' && 'Loading satchel…'}
        {load.status === 'error' && (
          <>
            Satchel unavailable.{' '}
            <button type="button" className={styles.retry} onClick={() => void refresh()}>
              Retry
            </button>
          </>
        )}
        {empty && 'Satchel empty'}
        {slots && !empty && `${packed} of ${SATCHEL_SLOTS} slots packed`}
      </span>
    </section>
  );
}
