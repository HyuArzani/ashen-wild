'use client';

import { useState, type FormEvent } from 'react';
import type { WorldRow } from '@ashen/protocol';
import { joinCodeProblem, normaliseCode } from '../lib/directory';
import { worldsApi, type WorldsApi } from '../lib/worldsApi';
import { WorldRowItem } from './WorldRowItem';
import styles from './WorldDirectory.module.css';

interface Props {
  busy: boolean;
  /** The found world and the code that found it; the same code is sent with the join. */
  onJoin(world: WorldRow, code: string): void;
  api?: WorldsApi;
}

/** "Join with code" under the All tab: 6 characters -> POST /api/worlds/lookup -> the world row -> join with the same code. */
export function JoinWithCode({ busy, onJoin, api = worldsApi }: Props) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<{ world: WorldRow; code: string } | null>(null);
  const problem = joinCodeProblem(code);
  const ready = code.length === 6 && problem === null;

  const lookup = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (!ready || finding) return;
    setFinding(true);
    setError(null);
    setFound(null);
    const result = await api.lookup(code);
    setFinding(false);
    if (!result.ok) {
      if (result.code === 'unauthenticated') {
        window.location.assign('/?notice=signed_out');
        return;
      }
      setError(result.message);
      return;
    }
    setFound({ world: result.value, code });
  };

  return (
    <div className={styles.codeBox}>
      <button type="button" className={styles.quietButton} aria-expanded={open} onClick={() => setOpen((o) => !o)} data-testid="code-toggle">
        Join with code
      </button>
      {open && (
        <form onSubmit={(e) => void lookup(e)} className={styles.codeForm} aria-label="Join a private world with its code">
          <label className={styles.field}>
            <span className={styles.label}>6-character code from the world’s owner</span>
            <input
              className={`${styles.input} ${styles.codeInput}`}
              value={code}
              onChange={(e) => {
                setCode(normaliseCode(e.target.value));
                setError(null);
                setFound(null);
              }}
              placeholder="ABCDEF"
              maxLength={6}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={error !== null || problem !== null}
              aria-describedby="code-hint"
              disabled={finding}
              data-testid="code-input"
            />
          </label>
          <p id="code-hint" className={styles.hint}>
            Letters and digits; O, 0, I and 1 are never used.
          </p>
          {(error ?? problem) && (
            <p className={styles.error} role="alert" data-testid="code-error">
              {error ?? problem}
            </p>
          )}
          <button type="submit" className={styles.joinButton} disabled={!ready || finding} aria-busy={finding} data-testid="code-find">
            {finding ? 'Looking…' : 'Find world'}
          </button>
          {found && (
            <ul className={styles.list} aria-label="World found">
              <WorldRowItem world={found.world} now={Date.now()} busy={busy} onJoin={(w) => onJoin(w, found.code)} />
            </ul>
          )}
        </form>
      )}
    </div>
  );
}
