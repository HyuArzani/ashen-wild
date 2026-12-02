/**
 * Reconnect tokens the server hands out per join code (ADR 0005: identity
 * itself lives on the account, never here). Every accessor is safe without
 * storage (SSR, private mode, quota) and falls back to memory.
 */

const RECONNECT_PREFIX = 'ashen.reconnect.';

const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    const v = globalThis.localStorage?.getItem(key);
    if (v !== null && v !== undefined) return v;
  } catch {
    // storage unavailable
  }
  return memory.get(key) ?? null;
}

function write(key: string, value: string): void {
  memory.set(key, value);
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // storage unavailable; the in-memory copy still serves this tab
  }
}

function remove(key: string): void {
  memory.delete(key);
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // ignore
  }
}

export interface StoredReconnect {
  token: string;
  playerId: string;
  /** Epoch ms when the token was issued. */
  at: number;
}

export function getReconnect(code: string): StoredReconnect | null {
  const raw = read(RECONNECT_PREFIX + code.toUpperCase());
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const r = parsed as Partial<StoredReconnect>;
    if (typeof r.token !== 'string' || typeof r.playerId !== 'string' || typeof r.at !== 'number') return null;
    return { token: r.token, playerId: r.playerId, at: r.at };
  } catch {
    return null;
  }
}

export function setReconnect(code: string, value: Omit<StoredReconnect, 'at'> & { at?: number }): void {
  write(RECONNECT_PREFIX + code.toUpperCase(), JSON.stringify({ token: value.token, playerId: value.playerId, at: value.at ?? Date.now() }));
}

export function clearReconnect(code: string): void {
  remove(RECONNECT_PREFIX + code.toUpperCase());
}

const ACCOUNT_KEY = 'ashen.account';

/** Removes every stored reconnect token (sign out, account change). */
export function clearAllReconnects(): void {
  for (const key of [...memory.keys()]) if (key.startsWith(RECONNECT_PREFIX)) memory.delete(key);
  try {
    const store = globalThis.localStorage;
    if (!store) return;
    const doomed: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(RECONNECT_PREFIX)) doomed.push(key);
    }
    for (const key of doomed) store.removeItem(key);
  } catch {
    // storage unavailable
  }
}

/** Remembers which account the stored tokens belong to; a different account drops them so tokens are never offered across accounts. */
export function bindAccount(userId: string): void {
  if (read(ACCOUNT_KEY) !== userId) {
    clearAllReconnects();
    write(ACCOUNT_KEY, userId);
  }
}
