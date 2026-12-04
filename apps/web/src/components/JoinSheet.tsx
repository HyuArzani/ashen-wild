'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { CHARACTER_BY_ID, type CharacterId } from '@ashen/game-data';
import type { WorldRow } from '@ashen/protocol';
import { fullReason, islandCountText } from '../lib/directory';
import { nextTrapIndex } from '../lib/focusTrap';
import { worldsApi, type WorldsApi } from '../lib/worldsApi';
import { CharacterPicker } from './CharacterPicker';
import styles from './WorldDirectory.module.css';

interface Props {
  world: WorldRow;
  /** Private code the player typed; sent with the join so a first-time member passes the check. */
  code?: string;
  /** Character offered to a first-time member (the profile character). */
  defaultCharacterId: CharacterId;
  onClose(): void;
  api?: WorldsApi;
}

/**
 * Character choice and the join call. A returning member (the row says which
 * character they have) sees it locked: it was fixed on their first join. The
 * in-world character is `member.characterId` from the response, and the server
 * reads it from the membership row at hello; the sheet only navigates to /play.
 */
export function JoinSheet({ world, code, defaultCharacterId, onClose, api = worldsApi }: Props) {
  const router = useRouter();
  const idBase = useId();
  const ref = useRef<HTMLDivElement>(null);
  const locked = world.characterId !== undefined;
  const [characterId, setCharacterId] = useState<CharacterId>(world.characterId ?? defaultCharacterId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reason = fullReason(world);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
  }, []);

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape' && !busy) {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])];
    if (items.length === 0) return;
    e.preventDefault();
    items[nextTrapIndex(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey)]?.focus();
  };

  const join = async (): Promise<void> => {
    if (busy || reason) return;
    setBusy(true);
    setError(null);
    const result = await api.join(world.id, { characterId, ...(code ? { code } : {}) }, world);
    if (!result.ok) {
      if (result.code === 'unauthenticated') {
        window.location.assign('/?notice=signed_out');
        return;
      }
      setError(result.message);
      setBusy(false);
      return;
    }
    router.push(`/play?world=${encodeURIComponent(result.value.world.id)}`);
  };

  return (
    <div className={styles.sheetBackdrop} onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={ref} className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby={`${idBase}-title`} onKeyDown={onKey} data-testid="join-sheet">
        <h2 id={`${idBase}-title`} className={styles.sheetTitle}>
          Join {world.name}
        </h2>
        <p className={styles.hint}>
          Hosted by {world.ownerDisplayName} · {world.online}/{world.maxPlayers} players online · <span data-testid="join-islands">{islandCountText(world)}</span>
        </p>
        {locked ? (
          <p className={styles.lockedCharacter} data-testid="join-locked-character">
            You are playing <strong>{CHARACTER_BY_ID[characterId].name}</strong> in this world. A character is fixed the first time you join.
          </p>
        ) : (
          <>
            <CharacterPicker characterId={characterId} onCharacter={setCharacterId} disabled={busy} />
            <p className={styles.hint}>The character you pick is fixed for this world once you join.</p>
          </>
        )}
        {(error ?? reason) && (
          <p className={styles.error} role="alert" data-testid="join-error">
            {error ?? reason}
          </p>
        )}
        <div className={styles.sheetActions}>
          <button type="button" className={styles.joinButton} onClick={() => void join()} disabled={busy || reason !== null} aria-busy={busy} data-testid="join-confirm">
            {busy ? 'Joining…' : locked ? 'Continue' : 'Join world'}
          </button>
          <button type="button" className={styles.quietButton} onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
