'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { authApi, describeAuthError, type AuthFailureCode, type AuthResult } from '../lib/authApi';
import styles from './SignInCard.module.css';

type Mode = 'signin' | 'register';
type Busy = 'signin' | 'register' | 'guest' | null;
type Failure = { code: AuthFailureCode; message: string };

/** Notices the rest of the app can send the player here with (`/?notice=...`). */
const NOTICES: Record<string, string> = {
  signed_out: 'Your sign-in has ended. Sign in again to continue.',
};

export function noticeText(key: string | undefined): string | null {
  return key ? (NOTICES[key] ?? null) : null;
}

/** Sign-in card (03 §10a): emblem, email, password, Sign in, Continue as guest, and a Register link that swaps the form. */
export function SignInCard({ notice }: { notice: string | null }) {
  const router = useRouter();
  const idBase = useId();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  const finish = (result: AuthResult<unknown>): void => {
    if (result.ok) {
      // keep the form locked while the next page loads
      router.replace('/home');
      router.refresh();
      return;
    }
    setFailure({ code: result.code, message: result.message });
    setBusy(null);
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setFailure(null);
    setBusy(mode);
    finish(mode === 'signin' ? await authApi.login(email.trim(), password) : await authApi.register(email.trim(), password, displayName.trim() || undefined));
  };

  const guest = async (): Promise<void> => {
    if (busy) return;
    setFailure(null);
    setBusy('guest');
    finish(await authApi.guest());
  };

  const switchMode = (next: Mode): void => {
    setMode(next);
    setFailure(null);
  };

  const emailBad = failure?.code === 'email_taken' || failure?.code === 'invalid_credentials' || failure?.code === 'invalid_input';
  const passwordBad = failure?.code === 'invalid_credentials' || failure?.code === 'invalid_input';
  const errorId = `${idBase}-error`;
  const spinner = <span className={styles.spinner} aria-hidden="true" />;
  const register = mode === 'register';

  return (
    <main className={styles.main}>
      <section className={styles.card} aria-labelledby={`${idBase}-title`}>
        <header className={styles.brand}>
          {/* decorative; the title beside it names the game */}
          <img className={styles.emblem} src="/assets/ui/logo/ashen_wilds_emblem.svg" alt="" width={96} height={96} />
          <h1 id={`${idBase}-title`} className={styles.title}>
            ASHEN WILDS
          </h1>
        </header>

        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        )}

        <form className={styles.form} onSubmit={submit} noValidate>
          <h2 className={styles.heading}>{register ? 'Create an account' : 'Sign in'}</h2>
          {register && (
            <label className={styles.field}>
              <span className={styles.label}>Display name (optional)</span>
              <input className={styles.input} value={displayName} maxLength={24} autoComplete="nickname" onChange={(e) => setDisplayName(e.target.value)} disabled={busy !== null} />
            </label>
          )}
          <label className={styles.field}>
            <span className={styles.label}>Email</span>
            <input
              className={styles.input}
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={emailBad}
              aria-describedby={failure ? errorId : undefined}
              disabled={busy !== null}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Password</span>
            <input
              className={styles.input}
              type="password"
              autoComplete={register ? 'new-password' : 'current-password'}
              required
              minLength={register ? 10 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={passwordBad}
              aria-describedby={register ? `${idBase}-pw-hint${failure ? ` ${errorId}` : ''}` : failure ? errorId : undefined}
              disabled={busy !== null}
            />
          </label>
          {register && (
            <p id={`${idBase}-pw-hint`} className={styles.hint}>
              10 to 128 characters.
            </p>
          )}

          {failure && (
            <p id={errorId} className={styles.error} role="alert">
              {failure.message || describeAuthError(failure.code)}
            </p>
          )}

          <button type="submit" className={styles.primary} disabled={busy !== null} aria-busy={busy === mode}>
            {busy === mode && spinner}
            {register ? (busy === 'register' ? 'Creating account…' : 'Create account') : busy === 'signin' ? 'Signing in…' : 'Sign in'}
          </button>
          {!register && (
            <button type="button" className={styles.secondary} onClick={guest} disabled={busy !== null} aria-busy={busy === 'guest'}>
              {busy === 'guest' && spinner}
              {busy === 'guest' ? 'Starting…' : 'Continue as guest'}
            </button>
          )}
        </form>

        <p className={styles.switch}>
          {register ? 'Already have an account? ' : 'New here? '}
          <button type="button" className={styles.link} onClick={() => switchMode(register ? 'signin' : 'register')} disabled={busy !== null}>
            {register ? 'Sign in' : 'Register'}
          </button>
        </p>
      </section>
    </main>
  );
}
