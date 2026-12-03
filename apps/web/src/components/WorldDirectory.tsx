'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CharacterId } from '@ashen/game-data';
import type { AuthUser, WorldRow } from '@ashen/protocol';
import { describeHelloRefusal } from '../lib/directory';
import { authApi } from '../lib/authApi';
import { bindAccount } from '../lib/identity';
import { AccountPanel } from './AccountPanel';
import { CreateWorld } from './CreateWorld';
import { DirectorySatchel } from './DirectorySatchel';
import { ExpeditionMemberCard } from './ExpeditionMemberCard';
import { JoinSheet } from './JoinSheet';
import { JoinWithCode } from './JoinWithCode';
import { WorldList } from './WorldList';
import styles from './WorldDirectory.module.css';

type Tab = 'all' | 'mine' | 'create';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'all', label: 'All worlds' },
  { id: 'mine', label: 'My worlds' },
  { id: 'create', label: 'Create' },
];

interface Props {
  user: AuthUser;
  /** `?refused=<hello error code>`: the server refused a hello and sent the player back here. */
  refused?: string;
}

/** What a signed-in player lands on: account, profile, and the world directory (02 §17, 03 §10a). */
export function WorldDirectory({ user: initialUser, refused }: Props) {
  const [user, setUser] = useState(initialUser);
  const [tab, setTab] = useState<Tab>('all');
  const [joining, setJoining] = useState<{ world: WorldRow; code?: string } | null>(null);
  const [upgradeRequest, setUpgradeRequest] = useState(0);
  const [displayName, setName] = useState(initialUser.displayName);
  const [characterId, setCharacter] = useState<CharacterId>(initialUser.characterId);
  const [profile, setProfile] = useState<{ status: 'idle' | 'saving' | 'saved' } | { status: 'error'; message: string }>({ status: 'idle' });
  const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const refusal = describeHelloRefusal(refused);

  useEffect(() => {
    bindAccount(initialUser.id);
    return () => {
      if (nameTimer.current) clearTimeout(nameTimer.current);
    };
  }, [initialUser.id]);

  // Profile is saved on the account (PATCH /me); the server validates, the card only reports the outcome.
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

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const last = TABS.length - 1;
    const next = e.key === 'ArrowRight' ? (index === last ? 0 : index + 1) : e.key === 'ArrowLeft' ? (index === 0 ? last : index - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null;
    if (next === null) return;
    e.preventDefault();
    const target = TABS[next];
    if (target) setTab(target.id);
    tabs.current[next]?.focus();
  };

  const requestUpgrade = (): void => {
    setUpgradeRequest((n) => n + 1);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className={styles.directory} data-testid="directory">
      <header className={styles.header}>
        <h1 className={styles.title}>ASHEN WILDS</h1>
        <p className={styles.subtitle}>Join a world other players are building, or start your own.</p>
      </header>

      <AccountPanel user={user} onUser={setUser} upgradeRequest={upgradeRequest} />

      <details className={styles.profile}>
        <summary className={styles.profileSummary}>
          Your profile · {displayName.trim() || user.displayName}
        </summary>
        <ExpeditionMemberCard displayName={displayName} characterId={characterId} onDisplayName={onName} onCharacter={onCharacter} />
        <p className={profile.status === 'error' ? styles.error : styles.hint} role={profile.status === 'error' ? 'alert' : 'status'} aria-live="polite">
          {profile.status === 'saving' && 'Saving profile…'}
          {profile.status === 'saved' && 'Profile saved to your account. The character you pick here is the starting choice for worlds you join for the first time.'}
          {profile.status === 'error' && `Profile not saved. ${profile.message}`}
        </p>
      </details>

      <DirectorySatchel />

      {refusal && (
        <p className={styles.error} role="alert" data-testid="refused-notice">
          {refusal}
        </p>
      )}

      <div className={styles.tabs} role="tablist" aria-label="World directory">
        {TABS.map((t, index) => (
          <button
            key={t.id}
            ref={(el) => {
              tabs.current[index] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`${styles.tab} ${tab === t.id ? styles.tabActive : ''}`}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onTabKey(e, index)}
            data-testid={`tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className={styles.panel}>
        {tab === 'all' && (
          <>
            <JoinWithCode busy={joining !== null} onJoin={(world, code) => setJoining({ world, code })} />
            <WorldList key="all" tab="all" busy={joining !== null} onJoin={(world) => setJoining({ world })} onSwitchTab={setTab} />
          </>
        )}
        {tab === 'mine' && <WorldList key="mine" tab="mine" busy={joining !== null} onJoin={(world) => setJoining({ world })} onSwitchTab={setTab} />}
        {tab === 'create' && <CreateWorld user={user} onUpgrade={requestUpgrade} />}
      </div>

      <p className={styles.hint}>Desktop: WASD or arrows to move, Space dodge, E interact, J attack, Q ability, M map, Esc settings. Touch: on-screen controls.</p>

      {joining && <JoinSheet world={joining.world} code={joining.code} defaultCharacterId={characterId} onClose={() => setJoining(null)} />}
    </div>
  );
}
