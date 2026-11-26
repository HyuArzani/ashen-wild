import { CharacterIdSchema, type CharacterId } from '@ashen/game-data';

/**
 * Prototype identity (ADR 0002): a stable anonymous user id minted by the
 * browser, plus the expedition member's display name, character and the
 * reconnect tokens the server hands out per join code. Every accessor is
 * safe without storage (SSR, private mode, quota) and falls back to memory.
 */

const USER_KEY = 'ashen.userId';
const NAME_KEY = 'ashen.displayName';
const CHARACTER_KEY = 'ashen.characterId';
const RECONNECT_PREFIX = 'ashen.reconnect.';

export const DEFAULT_CHARACTER_ID: CharacterId = 'rowan';
export const DEFAULT_DISPLAY_NAME = 'Wanderer';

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

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // fall through
  }
  return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Stable anonymous id for this browser; minted on first use. */
export function getUserId(): string {
  const existing = read(USER_KEY);
  if (existing && existing.length > 0) return existing;
  const id = randomId();
  write(USER_KEY, id);
  return id;
}

export function getDisplayName(): string {
  const v = read(NAME_KEY)?.trim() ?? '';
  return v.length > 0 ? v.slice(0, 24) : DEFAULT_DISPLAY_NAME;
}

export function setDisplayName(name: string): void {
  const trimmed = name.trim().slice(0, 24);
  if (trimmed.length === 0) remove(NAME_KEY);
  else write(NAME_KEY, trimmed);
}

export function getCharacterId(): CharacterId {
  const parsed = CharacterIdSchema.safeParse(read(CHARACTER_KEY));
  return parsed.success ? parsed.data : DEFAULT_CHARACTER_ID;
}

export function setCharacterId(id: CharacterId): void {
  write(CHARACTER_KEY, id);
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
