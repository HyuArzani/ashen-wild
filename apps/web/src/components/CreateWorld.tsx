'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { MAX_PLAYERS_LIMIT, WORLD_NAME_MAX, type AuthUser, type CreateWorldRequest, type WorldRow, type WorldVisibility } from '@ashen/protocol';
import { CHARACTER_BY_ID } from '@ashen/game-data';
import { WorldSeedSchema } from '@ashen/worldgen';
import { worldsApi, type WorldsApi } from '../lib/worldsApi';
import styles from './WorldDirectory.module.css';

interface Props {
  user: AuthUser;
  /** Guests are sent to the account upgrade flow instead of a form. */
  onUpgrade(): void;
  api?: WorldsApi;
}

/** Create tab. Guests get an explanation (the server refuses them with 403 guest_forbidden); accounts get the form. */
export function CreateWorld({ user, onUpgrade, api = worldsApi }: Props) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [visibility, setVisibility] = useState<WorldVisibility>('public');
  const [seed, setSeed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<WorldRow | null>(null);

  if (user.isGuest) {
    return (
      <div className={styles.state} data-testid="create-guest">
        <p>
          <strong>Guests can join worlds but not create them.</strong> Create an account to host your own world, choose its player cap and keep it under your name. Your guest progress and profile stay with you.
        </p>
        <button type="button" className={styles.joinButton} onClick={onUpgrade} data-testid="create-upgrade">
          Create account
        </button>
      </div>
    );
  }

  const enter = (world: WorldRow): void => {
    setBusy(true);
    router.push(`/play?world=${encodeURIComponent(world.id)}`);
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > WORLD_NAME_MAX) {
      setError(`Give the world a name of 1 to ${WORLD_NAME_MAX} characters.`);
      return;
    }
    const request: CreateWorldRequest = { name: trimmed, maxPlayers, visibility };
    if (seed.trim() !== '') {
      const parsed = WorldSeedSchema.safeParse(Number(seed.trim()));
      if (!parsed.success) {
        setError('The seed must be a whole number from 0 to 4294967295, or blank for a random one.');
        return;
      }
      request.seed = parsed.data;
    }
    setBusy(true);
    setError(null);
    const result = await api.create(request);
    if (!result.ok) {
      if (result.code === 'unauthenticated') {
        window.location.assign('/?notice=signed_out');
        return;
      }
      setError(result.message);
      setBusy(false);
      return;
    }
    // a private world's code is shown before entering; a public one goes straight in
    if (result.value.visibility === 'private' && result.value.code) {
      setCreated(result.value);
      setBusy(false);
      return;
    }
    enter(result.value);
  };

  if (created) {
    return (
      <div className={styles.state} data-testid="create-done">
        <p>
          <strong>{created.name}</strong> is ready. Share this code so friends can join; it is also kept under My worlds.
        </p>
        <p className={styles.bigCode} data-testid="created-code">
          {created.code}
        </p>
        <button type="button" className={styles.joinButton} onClick={() => enter(created)} disabled={busy} data-testid="create-enter">
          Enter world
        </button>
      </div>
    );
  }

  return (
    <form className={styles.createForm} onSubmit={(e) => void submit(e)} noValidate aria-label="Create a world" data-testid="create-form">
      <label className={styles.field}>
        <span className={styles.label}>World name</span>
        <input className={styles.input} value={name} maxLength={WORLD_NAME_MAX} onChange={(e) => setName(e.target.value)} placeholder="Ember Reach" required disabled={busy} data-testid="create-name" />
      </label>
      <label className={styles.field}>
        <span className={styles.label}>Player cap (online at once)</span>
        <select className={styles.input} value={maxPlayers} onChange={(e) => setMaxPlayers(Number(e.target.value))} disabled={busy} data-testid="create-cap">
          {Array.from({ length: MAX_PLAYERS_LIMIT }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n} {n === 1 ? 'player' : 'players'}
            </option>
          ))}
        </select>
      </label>
      <fieldset className={styles.radioSet} disabled={busy}>
        <legend className={styles.label}>Visibility</legend>
        <label className={styles.radio}>
          <input type="radio" name="visibility" value="public" checked={visibility === 'public'} onChange={() => setVisibility('public')} data-testid="create-public" />
          <span>
            <strong>Public</strong> · listed for everyone
          </span>
        </label>
        <label className={styles.radio}>
          <input type="radio" name="visibility" value="private" checked={visibility === 'private'} onChange={() => setVisibility('private')} data-testid="create-private" />
          <span>
            <strong>Private</strong> · join by 6-character code only
          </span>
        </label>
      </fieldset>
      <label className={styles.field}>
        <span className={styles.label}>Seed (optional)</span>
        <input className={styles.input} inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} placeholder="Blank for random" disabled={busy} data-testid="create-seed" />
      </label>
      <p className={styles.lockedCharacter} data-testid="create-character">
        You will play <strong>{CHARACTER_BY_ID[user.characterId].name}</strong>, the character in your profile. It is fixed for this world once you create it; change it under Your profile first if you want another.
      </p>
      <p className={styles.hint}>The first island is always Hearth Isle. The archipelago is three to five islands rolled from the seed, and the last one is the final island.</p>
      {error && (
        <p className={styles.error} role="alert" data-testid="create-error">
          {error}
        </p>
      )}
      <button type="submit" className={styles.joinButton} disabled={busy} aria-busy={busy} data-testid="create-submit">
        {busy ? 'Creating…' : 'Create world'}
      </button>
    </form>
  );
}
