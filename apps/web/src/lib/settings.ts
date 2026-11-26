import { DEFAULT_BINDINGS, resolveBindings, type KeyBindings } from './keybindings';

/** Player preferences. Browser-local only (04 §6: IndexedDB/localStorage for preferences). */
export interface AudioSettings {
  master: number;
  music: number;
  ambience: number;
  effects: number;
}

/** Tap: one press starts an interaction. Hold: the interact key/button must stay held or the gather is cancelled (02 §15). */
export type InteractMode = 'tap' | 'hold';

export interface Settings {
  audio: AudioSettings;
  /** Touch control size multiplier, 0.75 to 1.5. */
  touchScale: number;
  /** Touch control opacity, 0.2 to 1. */
  touchOpacity: number;
  /** Less camera shake, wobble and floating motion. */
  reducedMotion: boolean;
  /** No full-screen hit/damage flashes; the scene uses outlines and text instead (02 §15, 03 §11). */
  reducedFlash: boolean;
  /** Mobile users may force the controls on; desktop can hide them. null = auto-detect. */
  showTouchControls: boolean | null;
  /** HUD and panel scale, 0.85 to 1.4; applied as --ui-scale on the play root. */
  uiScale: number;
  interactMode: InteractMode;
  /** Desktop key bindings by action (KeyboardEvent.code values). */
  keyBindings: KeyBindings;
}

export const UI_SCALE_MIN = 0.85;
export const UI_SCALE_MAX = 1.4;

export const DEFAULT_SETTINGS: Settings = {
  audio: { master: 0.8, music: 0.6, ambience: 0.7, effects: 0.9 },
  touchScale: 1,
  touchOpacity: 0.6,
  reducedMotion: false,
  reducedFlash: false,
  showTouchControls: null,
  uiScale: 1,
  interactMode: 'tap',
  keyBindings: { ...DEFAULT_BINDINGS },
};

/** Storage key. The value shape is versionless: missing fields take defaults, so older stored objects load unchanged. */
const KEY = 'ashen-wilds.settings.v1';

const num = (v: unknown, min: number, max: number, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/** Pure parser: any stored document (including older ones lacking fields) becomes a full, clamped Settings. */
export function parseSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  if (typeof raw !== 'object' || raw === null) return { ...d, keyBindings: { ...d.keyBindings } };
  const parsed = raw as Record<string, unknown>;
  const audio = typeof parsed.audio === 'object' && parsed.audio !== null ? (parsed.audio as Record<string, unknown>) : {};
  return {
    audio: {
      master: num(audio.master, 0, 1, d.audio.master),
      music: num(audio.music, 0, 1, d.audio.music),
      ambience: num(audio.ambience, 0, 1, d.audio.ambience),
      effects: num(audio.effects, 0, 1, d.audio.effects),
    },
    touchScale: num(parsed.touchScale, 0.75, 1.5, d.touchScale),
    touchOpacity: num(parsed.touchOpacity, 0.2, 1, d.touchOpacity),
    reducedMotion: bool(parsed.reducedMotion, d.reducedMotion),
    reducedFlash: bool(parsed.reducedFlash, d.reducedFlash),
    showTouchControls: typeof parsed.showTouchControls === 'boolean' ? parsed.showTouchControls : null,
    uiScale: num(parsed.uiScale, UI_SCALE_MIN, UI_SCALE_MAX, d.uiScale),
    interactMode: parsed.interactMode === 'hold' ? 'hold' : 'tap',
    keyBindings: resolveBindings(parsed.keyBindings),
  };
}

export function loadSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    return parseSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return parseSettings(null);
  }
}

export function saveSettings(settings: Settings): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage unavailable (private mode, quota); settings stay in memory
  }
}

/** True on devices whose primary pointer is coarse (touch). */
export function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(pointer: coarse)').matches ?? false;
}
