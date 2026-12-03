'use client';

import { useEffect, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { SATCHEL_SLOTS } from '@ashen/game-core';
import type { GameRuntime } from '../game/runtime';
import { dismissError, itemNameOf, retryable, SATCHEL_FAR_TEXT, satchelIsEmpty, slotStack, slotView } from '../game/satchel';
import { useStore } from '../lib/store';
import { SatchelIcon, SatchelSlotCell } from './SatchelSlotCell';
import styles from './SatchelPanel.module.css';

/** The game binds Enter and Space (Phaser captures them); stop them here so buttons in this panel can be activated from the keyboard. */
const keepActivationKeys = (e: ReactKeyboardEvent<HTMLElement>): void => {
  if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
};

/**
 * The account satchel in the world (02 §18). Always viewable; "Unpack" works within reach of a waystone, your campfire or the starting shore
 * and while alive. Each unpack is one whole stack, pending until the server confirms. The server makes the real checks and its answer is shown inline.
 */
export function SatchelPanel({ runtime }: { runtime: GameRuntime }) {
  const hud = useStore(runtime.hud);
  const satchel = useStore(runtime.satchel);
  const alive = hud.respawnIn === null;
  const inRange = hud.atCheckpoint;
  const canUnpack = alive && inRange;
  const retryId = retryable(satchel);
  const empty = satchelIsEmpty(satchel.slots) && satchel.pending.length === 0;

  useEffect(() => {
    runtime.satchel.set(dismissError);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') runtime.toggleSatchel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [runtime]);

  const why = !alive ? 'You cannot unpack while down.' : !inRange ? SATCHEL_FAR_TEXT : null;

  return (
    <div className={styles.backdrop}>
      <div className={styles.panel} role="dialog" onKeyDown={keepActivationKeys} aria-modal="true" aria-label="Satchel" data-testid="satchel-panel">
        <div className={styles.header}>
          <SatchelIcon file="satchel" size={32} />
          <h2 className={styles.title}>Satchel</h2>
          <button type="button" className={styles.close} onClick={runtime.toggleSatchel}>
            Close
          </button>
        </div>
        <p className={styles.hint} data-testid="satchel-hint">
          {empty ? 'Nothing packed. Use Leave world to carry up to 4 stacks to another world.' : why ? `Read only. ${why}` : 'Unpack a stack into your bag. It must fit entirely.'}
        </p>
        <ul className={styles.list} aria-label="Satchel slots">
          {Array.from({ length: SATCHEL_SLOTS }, (_, i) => {
            const view = slotView(satchel, i);
            const stack = slotStack(satchel, i);
            return (
              <li key={i} className={styles.slot}>
                <SatchelSlotCell index={i} stack={stack} view={view} />
                <span className={styles.name}>{stack ? `${itemNameOf(stack)}${stack.quantity > 1 ? ` x${stack.quantity}` : ''}` : 'Empty'}</span>
                {view !== 'empty' && (
                  <button
                    type="button"
                    className={styles.unpack}
                    disabled={!canUnpack || view === 'pending'}
                    onClick={() => runtime.satchelOps?.unpack(i)}
                    aria-label={`Unpack slot ${i + 1}${stack ? `: ${itemNameOf(stack)}` : ''}`}
                    data-testid={`unpack-${i}`}
                  >
                    <SatchelIcon file="unpack_here" size={24} />
                    {view === 'pending' ? 'Unpacking…' : 'Unpack'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {satchel.error && (
          <p className={styles.error} role="alert" data-testid="satchel-error">
            Could not unpack: {satchel.error.text}.
            {retryId && (
              <>
                {' '}
                <button type="button" className={styles.link} onClick={() => runtime.satchelOps?.retry(retryId)}>
                  Try again
                </button>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
