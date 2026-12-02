'use client';

import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { nextTrapIndex } from '../lib/focusTrap';
import styles from './AccountPanel.module.css';

interface Props {
  busy: boolean;
  onCreateAccount(): void;
  onConfirm(): void;
  /** Cancel or Esc; the caller returns focus to the Sign out button. */
  onCancel(): void;
}

/** Modal warning before a guest signs out. Focus starts on Create account (safest), Tab stays inside, Esc cancels. */
export function GuestSignOutDialog({ busy, onCreateAccount, onConfirm, onCancel }: Props) {
  const idBase = useId();
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      // keep Esc from also closing the settings panel or opening it
      e.stopPropagation();
      e.preventDefault();
      if (!busy) onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    e.preventDefault();
    const next = items[nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLButtonElement), e.shiftKey)];
    next?.focus();
  };

  return (
    <div className={styles.overlay}>
      <div ref={ref} className={styles.confirm} role="alertdialog" aria-modal="true" aria-labelledby={`${idBase}-title`} aria-describedby={`${idBase}-text`} onKeyDown={onKeyDown}>
        <h3 id={`${idBase}-title`} className={styles.confirmTitle}>
          Sign out of this guest account?
        </h3>
        <p id={`${idBase}-text`} className={styles.confirmText}>
          Signing out deletes this guest account for good. Its name and profile cannot be recovered. Create an account first to keep it.
        </p>
        <div className={styles.actions}>
          <button ref={first} type="button" className={styles.button} onClick={onCreateAccount} disabled={busy}>
            Create account
          </button>
          <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={onConfirm} disabled={busy} aria-busy={busy}>
            {busy ? 'Signing out…' : 'Sign out and lose it'}
          </button>
          <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
