'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { ISLAND_TEMPLATE_BY_ID, ISLAND_TEMPLATE_IDS, type CharacterId, type IslandTemplateId } from '@ashen/game-data';
import { JoinCodeSchema } from '@ashen/protocol';
import { getCharacterId, getDisplayName, setCharacterId, setDisplayName } from '../lib/identity';
import { listWorlds } from '../lib/saveStore';
import { ExpeditionMemberCard } from './ExpeditionMemberCard';
import styles from '../app/page.module.css';

const randomSeed = (): number => Math.floor(Math.random() * 0xffffffff);

type Path = 'solo' | 'host' | 'join';

/**
 * Lobby: three paths (solo, host online, join with code) sharing one
 * expedition member card. Navigation only; sessions are built in /play.
 */
export function NewWorldForm() {
  const router = useRouter();
  const [path, setPath] = useState<Path>('solo');
  const [seed, setSeed] = useState<string>('');
  const [template, setTemplate] = useState<IslandTemplateId>('hearth_isle');
  const [code, setCode] = useState('');
  const [displayName, setName] = useState('');
  const [characterId, setCharacter] = useState<CharacterId>('rowan');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mvpTemplates = ISLAND_TEMPLATE_IDS.filter((id) => ISLAND_TEMPLATE_BY_ID[id].mvp);
  const [saved, setSaved] = useState<{ key: string; seed: number; template: IslandTemplateId }[]>([]);

  // Identity lives in localStorage; read it after mount so the server render matches.
  useEffect(() => {
    setName(getDisplayName());
    setCharacter(getCharacterId());
    void listWorlds().then((keys) => {
      const parsed = keys.flatMap((key) => {
        const m = /^world:([a-z_]+):(\d+)$/.exec(key);
        const template = m?.[1];
        return m && template && template in ISLAND_TEMPLATE_BY_ID ? [{ key, seed: Number(m[2]), template: template as IslandTemplateId }] : [];
      });
      setSaved(parsed);
    });
  }, []);

  const onName = (name: string): void => {
    setName(name);
    setDisplayName(name);
  };
  const onCharacter = (id: CharacterId): void => {
    setCharacter(id);
    setCharacterId(id);
  };

  const go = (href: string): void => {
    setBusy(true);
    setError(null);
    router.push(href);
  };

  const parsedSeed = (): number => (seed.trim() === '' ? randomSeed() : Number(seed) >>> 0);

  const startSolo = (event: FormEvent): void => {
    event.preventDefault();
    go(`/play?seed=${parsedSeed()}&island=${template}&character=${characterId}&new=1`);
  };

  const hostOnline = (event: FormEvent): void => {
    event.preventDefault();
    go(`/play?mode=host&seed=${parsedSeed()}&island=${template}&character=${characterId}`);
  };

  const joinWithCode = (event: FormEvent): void => {
    event.preventDefault();
    const parsed = JoinCodeSchema.safeParse(code.trim().toUpperCase());
    if (!parsed.success) {
      setError('Enter the 6-character code your host shared (letters and digits, no O, 0, I or 1).');
      return;
    }
    go(`/play?mode=join&code=${parsed.data}&character=${characterId}`);
  };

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
      <ExpeditionMemberCard displayName={displayName} characterId={characterId} onDisplayName={onName} onCharacter={onCharacter} />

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
            <button type="submit" className={styles.button} disabled={busy}>
              {busy ? 'Starting…' : 'New world'}
            </button>
            <button type="button" className={`${styles.button} ${styles.secondary}`} onClick={() => setSeed(String(randomSeed()))} disabled={busy}>
              Random seed
            </button>
          </div>
          {saved.length > 0 && (
            <div className={styles.field}>
              <span className={styles.label}>Continue a saved world</span>
              <div className={styles.row}>
                {saved.map((w) => (
                  <button key={w.key} type="button" className={`${styles.button} ${styles.secondary}`} disabled={busy} onClick={() => go(`/play?seed=${w.seed}&island=${w.template}&character=${characterId}`)}>
                    {ISLAND_TEMPLATE_BY_ID[w.template].name} · seed {w.seed}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      )}

      {path === 'host' && (
        <form onSubmit={hostOnline} className={styles.field} role="tabpanel">
          <p className={styles.hint}>Creates a room on the server. You get a 6-character code to share with up to three friends.</p>
          {worldFields}
          <div className={styles.row}>
            <button type="submit" className={styles.button} disabled={busy}>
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
              aria-invalid={error !== null}
              disabled={busy}
            />
          </label>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          <div className={styles.row}>
            <button type="submit" className={styles.button} disabled={busy || code.length !== 6}>
              {busy ? 'Joining…' : 'Join expedition'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
