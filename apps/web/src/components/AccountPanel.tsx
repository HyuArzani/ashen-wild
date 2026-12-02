'use client';

import { useState, type FormEvent } from 'react';
import type { AuthUser } from '@ashen/protocol';
import { authApi } from '../lib/authApi';
import { clearAllReconnects } from '../lib/identity';
import styles from './AccountPanel.module.css';

interface Props {
  user: AuthUser;
  /** Called with the updated account after an upgrade. */
  onUser(user: AuthUser): void;
}

/** Who is signed in, Sign out, and for guests a "Create account" upgrade that keeps the same user id. */
export function AccountPanel({ user, onUser }: Props) {
  const [upgrading, setUpgrading] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'upgrade' | 'logout' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upgrade = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setBusy('upgrade');
    const result = await authApi.upgrade(email.trim(), password);
    setBusy(null);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setPassword('');
    setUpgrading(false);
    onUser(result.value);
  };

  const signOut = async (): Promise<void> => {
    if (busy) return;
    setError(null);
    setBusy('logout');
    clearAllReconnects();
    const result = await authApi.logout();
    // a failed logout still lands on the sign-in page only when the cookie is gone; otherwise say so
    if (!result.ok && result.code === 'network') {
      setBusy(null);
      setError(result.message);
      return;
    }
    window.location.assign('/');
  };

  return (
    <div className={styles.account} data-testid="account-panel">
      <p className={styles.who}>
        Signed in as <strong data-testid="account-name">{user.displayName}</strong>
        <span className={styles.badge}>{user.isGuest ? 'Guest' : (user.email ?? 'Account')}</span>
      </p>
      {user.isGuest && !upgrading && !confirmingSignOut && (
        <p className={styles.hint}>This guest account lasts while this browser stays signed in (30 days, renewed each visit). Signing out or clearing site data loses it unless you create an account.</p>
      )}

      {upgrading && (
        <form className={styles.form} onSubmit={upgrade} noValidate aria-label="Create account">
          <label className={styles.field}>
            <span className={styles.label}>Email</span>
            <input className={styles.input} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy !== null} />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Password (10 to 128 characters)</span>
            <input className={styles.input} type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} disabled={busy !== null} />
          </label>
          <div className={styles.actions}>
            <button type="submit" className={styles.button} disabled={busy !== null} aria-busy={busy === 'upgrade'}>
              {busy === 'upgrade' ? 'Creating account…' : 'Save account'}
            </button>
            <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={() => setUpgrading(false)} disabled={busy !== null}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {confirmingSignOut && (
        <div className={styles.confirm} role="alertdialog" aria-label="Sign out of guest account">
          <p className={styles.confirmText}>Signing out deletes this guest account for good. Its name and profile cannot be recovered. Create an account first to keep it.</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setConfirmingSignOut(false);
                setUpgrading(true);
              }}
              disabled={busy !== null}
            >
              Create account
            </button>
            <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={signOut} disabled={busy !== null} aria-busy={busy === 'logout'}>
              {busy === 'logout' ? 'Signing out…' : 'Sign out and lose it'}
            </button>
            <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={() => setConfirmingSignOut(false)} disabled={busy !== null}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {!upgrading && !confirmingSignOut && (
        <div className={styles.actions}>
          {user.isGuest && (
            <button type="button" className={styles.button} onClick={() => setUpgrading(true)} disabled={busy !== null}>
              Create account
            </button>
          )}
          <button type="button" className={`${styles.button} ${styles.quiet}`} onClick={user.isGuest ? () => setConfirmingSignOut(true) : signOut} disabled={busy !== null} aria-busy={busy === 'logout'}>
            {busy === 'logout' ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      )}
    </div>
  );
}
