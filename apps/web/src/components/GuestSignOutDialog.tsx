'use client';

import { useEffect, useId, useRef, type PointerEvent } from 'react';
import { nextTrapIndex } from '../lib/focusTrap';
import styles from './AccountPanel.module.css';

interface Props {
  busy: boolean;
  onCreateAccount(): void;
  onConfirm(): void;
  /** Cancel or Esc; the caller returns focus to the Sign out button. */
  onCancel(): void;
}

/** Modal warning before a guest signs out. Focus starts on Create account (safest), Tab stays inside, Esc cancels; keys are handled at document level while open. */
export function GuestSignOutDialog({ busy, onCreateAccount, onConfirm, onCancel }: Props) {
  const idBase = useId();
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);

  const busyRef = useRef(busy);
  busyRef.current = busy;
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  // While mounted: Esc and Tab are handled at document level (capture) so they work whatever has focus,
  // never reach the Settings/game handlers, and focus can never rest outside the dialog.
  useEffect(() => {
    first.current?.focus();
    const items = (): HTMLButtonElement[] => [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const onKey = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        if (!busyRef.current) cancelRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      e.preventDefault();
      const list = items();
      list[nextTrapIndex(list.length, list.indexOf(document.activeElement as HTMLButtonElement), e.shiftKey)]?.focus();
    };
    const onFocusIn = (e: FocusEvent): void => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) (items()[0] ?? first.current)?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  // A press on the backdrop must not move focus away or close anything.
  const keepFocus = (e: PointerEvent<HTMLDivElement>): void => {
    if (e.target === e.currentTarget) {
      e.preventDefault();
      first.current?.focus();
    }
  };

  return (
    <div className={styles.overlay} onPointerDown={keepFocus} onClick={() => first.current?.focus()}>
      <div ref={ref} className={styles.confirm} role="alertdialog" aria-modal="true" aria-labelledby={`${idBase}-title`} aria-describedby={`${idBase}-text`}>
        <h3 id={`${idBase}-title`} className={styles.confirmTitle}>
          Sign out of this guest account?
        </h3>
        <p id={`${idBase}-text`} className={styles.confirmText}>
          Signing out deletes this guest account for good. Its name, profile and satchel, with any items packed in it, cannot be recovered. Create an account first to keep it.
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
