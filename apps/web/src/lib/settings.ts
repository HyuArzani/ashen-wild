/** Player preferences. Browser-local only (04 §6: IndexedDB/localStorage for preferences). */
export interface AudioSettings {
  master: number;
  music: number;
  ambience: number;
  effects: number;
}

export interface Settings {
  audio: AudioSettings;
  /** Touch control size multiplier, 0.75 to 1.5. */
  touchScale: number;
  /** Touch control opacity, 0.2 to 1. */
  touchOpacity: number;
  reducedMotion: boolean;
  /** Mobile users may force the controls on; desktop can hide them. null = auto-detect. */
  showTouchControls: boolean | null;
}

export const DEFAULT_SETTINGS: Settings = {
  audio: { master: 0.8, music: 0.6, ambience: 0.7, effects: 0.9 },
  touchScale: 1,
  touchOpacity: 0.6,
  reducedMotion: false,
  showTouchControls: null,
};

const KEY = 'ashen-wilds.settings.v1';

const clamp01 = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

export function loadSettings(): Settings {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings> & { audio?: Partial<AudioSettings> };
    const d = DEFAULT_SETTINGS;
    return {
      audio: {
        master: clamp01(parsed.audio?.master, d.audio.master),
        music: clamp01(parsed.audio?.music, d.audio.music),
        ambience: clamp01(parsed.audio?.ambience, d.audio.ambience),
        effects: clamp01(parsed.audio?.effects, d.audio.effects),
      },
      touchScale: typeof parsed.touchScale === 'number' ? Math.min(1.5, Math.max(0.75, parsed.touchScale)) : d.touchScale,
      touchOpacity: typeof parsed.touchOpacity === 'number' ? Math.min(1, Math.max(0.2, parsed.touchOpacity)) : d.touchOpacity,
      reducedMotion: typeof parsed.reducedMotion === 'boolean' ? parsed.reducedMotion : d.reducedMotion,
      showTouchControls: typeof parsed.showTouchControls === 'boolean' ? parsed.showTouchControls : null,
    };
  } catch {
    return DEFAULT_SETTINGS;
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
