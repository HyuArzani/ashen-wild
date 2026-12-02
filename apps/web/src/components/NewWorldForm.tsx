'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ISLAND_TEMPLATE_BY_ID, ISLAND_TEMPLATE_IDS, type CharacterId, type IslandTemplateId } from '@ashen/game-data';
import { JoinCodeSchema, type AuthUser } from '@ashen/protocol';
import { authApi } from '../lib/authApi';
import { bindAccount } from '../lib/identity';
import { listWorlds } from '../lib/saveStore';
import { AccountPanel } from './AccountPanel';
import { ExpeditionMemberCard } from './ExpeditionMemberCard';
import styles from '../app/page.module.css';

const randomSeed = (): number => Math.floor(Math.random() * 0xffffffff);

type Path = 'solo' | 'host' | 'join';

type SavedWorlds = { status: 'loading' } | { status: 'ready'; worlds: { key: string; seed: number; template: IslandTemplateId }[] } | { status: 'failed'; error: string };

/** Mirrors the server's join code alphabet (apps/game-server generateJoinCode): no O, 0, I or 1. */
const JOIN_CODE_EXCLUDED = /[OI01]/;

/** Why a partially typed code can never be valid, or null while it still could be. */
export function joinCodeProblem(code: string): string | null {
  const bad = code.match(JOIN_CODE_EXCLUDED);
  if (bad) return `Codes never contain ${bad[0]}. Check for a look-alike: O vs Q, 0 vs D, I vs L, 1 vs 7.`;
  if (code.length === 6 && !JoinCodeSchema.safeParse(code).success) return 'That is not a valid code.';
  return null;
}

/**
 * Lobby: three paths (solo, host online, join with code) sharing one
 * expedition member card. Navigation only; sessions are built in /play.
 */
export function NewWorldForm({ user: initialUser }: { user: AuthUser }) {
  const router = useRouter();
  const [path, setPath] = useState<Path>('solo');
  const [seed, setSeed] = useState<string>('');
  const [template, setTemplate] = useState<IslandTemplateId>('hearth_isle');
  const [code, setCode] = useState('');
  const [user, setUser] = useState(initialUser);
  const [displayName, setName] = useState(initialUser.displayName);
  const [characterId, setCharacter] = useState<CharacterId>(initialUser.characterId);
  const [profile, setProfile] = useState<{ status: 'idle' | 'saving' | 'saved' } | { status: 'error'; message: string }>({ status: 'idle' });
  const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mvpTemplates = ISLAND_TEMPLATE_IDS.filter((id) => ISLAND_TEMPLATE_BY_ID[id].mvp);
  const [saved, setSaved] = useState<SavedWorlds>({ status: 'loading' });

  const refreshSaved = (): void => {
    setSaved({ status: 'loading' });
    listWorlds().then(
      (keys) => {
        const worlds = keys.flatMap((key) => {
          const m = /^world:([a-z_]+):(\d+)$/.exec(key);
          const template = m?.[1];
          return m && template && template in ISLAND_TEMPLATE_BY_ID ? [{ key, seed: Number(m[2]), template: template as IslandTemplateId }] : [];
        });
        setSaved({ status: 'ready', worlds });
      },
      (err: unknown) => setSaved({ status: 'failed', error: err instanceof Error ? err.message : 'Saved worlds could not be read.' }),
    );
  };

  useEffect(() => {
    bindAccount(initialUser.id);
    refreshSaved();
    return () => {
      if (nameTimer.current) clearTimeout(nameTimer.current);
    };
  }, [initialUser.id]);

  // Profile is saved on the account (PATCH /me); the server validates, the form only reports the outcome.
  const saveProfile = async (patch: { displayName?: string; characterId?: CharacterId }): Promise<void> => {
    setProfile({ status: 'saving' });
    const result = await authApi.patchMe(patch);
    if (result.ok) {
      setUser(result.value);
      setProfile({ status: 'saved' });
    } else setProfile({ status: 'error', message: result.message });
  };

  const onName = (name: string): void => {
    setName(name);
    if (nameTimer.current) clearTimeout(nameTimer.current);
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed === user.displayName) return;
    nameTimer.current = setTimeout(() => void saveProfile({ displayName: trimmed }), 600);
  };
  const onCharacter = (id: CharacterId): void => {
    setCharacter(id);
    void saveProfile({ characterId: id });
  };

  const go = (href: string): void => {
    setBusy(true);
    setError(null);
    router.push(href);
  };

  const parsedSeed = (): number => (seed.trim() === '' ? randomSeed() : Number(seed) >>> 0);

  const startSolo = (event: FormEvent): void => {
    event.preventDefault();
    go(`/play?seed=${parsedSeed()}&island=${template}&new=1`);
  };

  const hostOnline = (event: FormEvent): void => {
    event.preventDefault();
    go(`/play?mode=host&seed=${parsedSeed()}&island=${template}`);
  };

  const codeProblem = joinCodeProblem(code);
  const codeReady = code.length === 6 && codeProblem === null;

  const joinWithCode = (event: FormEvent): void => {
    event.preventDefault();
    const parsed = JoinCodeSchema.safeParse(code.trim().toUpperCase());
    if (!parsed.success) {
      setError(codeProblem ?? 'Enter the 6-character code your host shared (letters and digits, no O, 0, I or 1).');
      return;
    }
    go(`/play?mode=join&code=${parsed.data}`);
  };

  const spinner = busy ? <span className={styles.spinner} aria-hidden="true" /> : null;

  const worldFields = (
    <>
      <label className={styles.field}>
        <span className={styles.label}>World seed (blank = random)</span>
        <input className={styles.input} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="e.g. 12345" disabled={busy} />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>Starting island</span>
        <select className={styles.select} value={template} onChange={(e) => setTemplate(e.target.value as IslandTemplateId)} disabled={busy}>
          {mvpTemplates.map((id) => (
            <option key={id} value={id}>
              {ISLAND_TEMPLATE_BY_ID[id].name}
            </option>
          ))}
        </select>
      </label>
    </>
  );

  return (
    <div className={styles.lobby}>
      <AccountPanel user={user} onUser={setUser} />
      <ExpeditionMemberCard displayName={displayName} characterId={characterId} onDisplayName={onName} onCharacter={onCharacter} />
      <p className={profile.status === 'error' ? styles.error : styles.hint} role={profile.status === 'error' ? 'alert' : 'status'} aria-live="polite">
        {profile.status === 'saving' && 'Saving profile…'}
        {profile.status === 'saved' && 'Profile saved to your account.'}
        {profile.status === 'error' && `Profile not saved. ${profile.message}`}
      </p>

      <div className={styles.tabs} role="tablist" aria-label="How to play">
        {(
          [
            ['solo', 'Play solo'],
            ['host', 'Host online'],
            ['join', 'Join with code'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={path === id} className={`${styles.tab} ${path === id ? styles.tabActive : ''}`} onClick={() => setPath(id)} disabled={busy}>
            {label}
          </button>
        ))}
      </div>

      {path === 'solo' && (
        <form onSubmit={startSolo} className={styles.field} role="tabpanel">
          {worldFields}
          <div className={styles.row}>
            <button type="submit" className={styles.button} disabled={busy} aria-busy={busy}>
              {spinner}
              {busy ? 'Starting…' : 'New world'}
            </button>
            <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={() => setSeed(String(randomSeed()))} disabled={busy}>
              Random seed
            </button>
          </div>
          <div className={styles.field} aria-live="polite">
            <span className={styles.label}>Continue a saved world</span>
            {saved.status === 'loading' && (
              <p className={styles.hint} role="status" aria-busy="true">
                Looking for saved worlds…
              </p>
            )}
            {saved.status === 'failed' && (
              <p className={styles.error} role="alert">
                {saved.error}{' '}
                <button type="button" className={styles.inlineButton} onClick={refreshSaved}>
                  Retry
                </button>
              </p>
            )}
            {saved.status === 'ready' && saved.worlds.length === 0 && <p className={styles.hint}>No saved worlds yet. Solo worlds autosave here by seed and island.</p>}
            {saved.status === 'ready' && saved.worlds.length > 0 && (
              <div className={styles.row}>
                {saved.worlds.map((w) => (
                  <button key={w.key} type="button" className={`${styles.button} ${styles.secondary}`} disabled={busy} onClick={() => go(`/play?seed=${w.seed}&island=${w.template}`)}>
                    {ISLAND_TEMPLATE_BY_ID[w.template].name} · seed {w.seed}
                  </button>
                ))}
              </div>
            )}
          </div>
        </form>
      )}

      {path === 'host' && (
        <form onSubmit={hostOnline} className={styles.field} role="tabpanel">
          <p className={styles.hint}>Creates a room on the server. You get a 6-character code to share with up to three friends.</p>
          {worldFields}
          <div className={styles.row}>
            <button type="submit" className={styles.button} disabled={busy} aria-busy={busy}>
              {spinner}
              {busy ? 'Opening room…' : 'Host online'}
            </button>
            <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={() => setSeed(String(randomSeed()))} disabled={busy}>
              Random seed
            </button>
          </div>
        </form>
      )}

      {path === 'join' && (
        <form onSubmit={joinWithCode} className={styles.field} role="tabpanel">
          <label className={styles.field}>
            <span className={styles.label}>Join code</span>
            <input
              className={`${styles.input} ${styles.codeInput}`}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="ABCDEF"
              maxLength={6}
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={error !== null || codeProblem !== null}
              aria-describedby="join-code-hint"
              disabled={busy}
            />
          </label>
          <p id="join-code-hint" className={styles.hint}>
            6 letters or digits from your host. O, 0, I and 1 are never used.
          </p>
          {(error ?? codeProblem) && (
            <p className={styles.error} role="alert">
              {error ?? codeProblem}
            </p>
          )}
          <div className={styles.row}>
            <button type="submit" className={styles.button} disabled={busy || !codeReady} aria-busy={busy}>
              {spinner}
              {busy ? 'Joining…' : 'Join expedition'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
