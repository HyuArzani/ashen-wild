'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorldRow, WorldTab } from '@ashen/protocol';
import { AUTO_REFRESH_MS, startVisibleInterval } from '../lib/directory';
import { worldsApi, type WorldsApi } from '../lib/worldsApi';
import { WorldRowItem } from './WorldRowItem';
import styles from './WorldDirectory.module.css';

const FILTER_DEBOUNCE_MS = 300;

type Mode = 'initial' | 'manual' | 'auto';

interface Ready {
  status: 'ready';
  worlds: WorldRow[];
  nextCursor: string | null;
  /** Pages loaded; auto-refresh leaves a paged-in list alone so rows do not vanish under the cursor. */
  pages: number;
}
type ListState = { status: 'loading' } | { status: 'error'; message: string } | Ready;

interface Props {
  tab: WorldTab;
  busy: boolean;
  onJoin(world: WorldRow): void;
  onSwitchTab(tab: 'all' | 'mine' | 'create'): void;
  api?: WorldsApi;
}

/** One directory tab: name filter, refresh, 15 s auto-refresh while visible, cursor pagination, and loading / empty / error states. */
export function WorldList({ tab, busy, onJoin, onSwitchTab, api = worldsApi }: Props) {
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const request = useRef(0);
  const stateRef = useRef<ListState>(state);
  stateRef.current = state;

  useEffect(() => {
    const id = setTimeout(() => setQ(input.trim()), FILTER_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [input]);

  const fail = useCallback((code: string, message: string, mode: Mode): void => {
    if (code === 'unauthenticated') {
      window.location.assign('/?notice=signed_out');
      return;
    }
    if (mode === 'auto') return;
    if (stateRef.current.status === 'ready') setNotice(message);
    else setState({ status: 'error', message });
  }, []);

  const load = useCallback(
    async (mode: Mode): Promise<void> => {
      const current = stateRef.current;
      if (mode === 'auto' && current.status === 'ready' && current.pages > 1) return;
      const token = ++request.current;
      if (mode === 'initial') setState({ status: 'loading' });
      if (mode === 'manual') setRefreshing(true);
      setNotice(null);
      const result = await api.list({ tab, q });
      if (token !== request.current) return;
      setRefreshing(false);
      if (!result.ok) {
        fail(result.code, result.message, mode);
        return;
      }
      setNow(Date.now());
      setState({ status: 'ready', worlds: result.value.worlds, nextCursor: result.value.nextCursor, pages: 1 });
    },
    [api, tab, q, fail],
  );

  useEffect(() => {
    void load('initial');
    return () => {
      request.current += 1;
    };
  }, [load]);

  useEffect(() => startVisibleInterval(() => void load('auto'), AUTO_REFRESH_MS), [load]);

  const loadMore = async (): Promise<void> => {
    if (state.status !== 'ready' || !state.nextCursor || loadingMore) return;
    const token = ++request.current;
    setLoadingMore(true);
    setNotice(null);
    const result = await api.list({ tab, q, cursor: state.nextCursor });
    if (token !== request.current) return;
    setLoadingMore(false);
    if (!result.ok) {
      fail(result.code, result.message, 'manual');
      return;
    }
    setNow(Date.now());
    const more = result.value;
    setState((s) => {
      if (s.status !== 'ready') return s;
      const seen = new Set(s.worlds.map((w) => w.id));
      return { status: 'ready', worlds: [...s.worlds, ...more.worlds.filter((w) => !seen.has(w.id))], nextCursor: more.nextCursor, pages: s.pages + 1 };
    });
  };

  const label = tab === 'all' ? 'All worlds' : 'My worlds';

  return (
    <div className={styles.listPanel}>
      <div className={styles.toolbar}>
        <label className={styles.filter}>
          <span className={styles.srOnly}>Filter {label} by name</span>
          <input className={styles.input} type="search" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Filter by name" maxLength={40} data-testid="world-filter" />
        </label>
        <button type="button" className={styles.quietButton} onClick={() => void load('manual')} disabled={refreshing || state.status === 'loading'} aria-busy={refreshing} data-testid="world-refresh">
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {notice && (
        <p className={styles.error} role="alert">
          {notice}
        </p>
      )}

      {state.status === 'loading' && (
        <p className={styles.state} role="status" aria-busy="true" data-testid="world-loading">
          <span className={styles.spinner} aria-hidden="true" />
          Loading worlds…
        </p>
      )}

      {state.status === 'error' && (
        <div className={styles.state} role="alert" data-testid="world-error">
          <p className={styles.errorText}>{state.message}</p>
          <button type="button" className={styles.quietButton} onClick={() => void load('initial')}>
            Try again
          </button>
        </div>
      )}

      {state.status === 'ready' && state.worlds.length === 0 && (
        <div className={styles.state} data-testid="world-empty">
          {q ? (
            <p>No worlds match “{q}”.</p>
          ) : tab === 'mine' ? (
            <>
              <p>You have not joined any world yet.</p>
              <div className={styles.stateActions}>
                <button type="button" className={styles.quietButton} onClick={() => onSwitchTab('all')}>
                  Browse all worlds
                </button>
                <button type="button" className={styles.quietButton} onClick={() => onSwitchTab('create')}>
                  Create a world
                </button>
              </div>
            </>
          ) : (
            <>
              <p>No public worlds yet. Be the first to create one.</p>
              <button type="button" className={styles.quietButton} onClick={() => onSwitchTab('create')}>
                Create a world
              </button>
            </>
          )}
        </div>
      )}

      {state.status === 'ready' && state.worlds.length > 0 && (
        <>
          <ul className={styles.list} aria-label={label} data-testid="world-list">
            {state.worlds.map((w) => (
              <WorldRowItem key={w.id} world={w} now={now} showProgress={tab === 'mine'} busy={busy} onJoin={onJoin} />
            ))}
          </ul>
          {state.nextCursor && (
            <button type="button" className={styles.quietButton} onClick={() => void loadMore()} disabled={loadingMore} aria-busy={loadingMore} data-testid="world-load-more">
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </div>
  );
}
