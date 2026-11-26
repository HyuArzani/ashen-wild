import { describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from './keybindings';
import { DEFAULT_SETTINGS, parseSettings } from './settings';

describe('settings parser', () => {
  it('returns defaults for missing or corrupt storage', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings({ audio: 'loud' })).toEqual(DEFAULT_SETTINGS);
  });

  it('migrates a pre-M8 stored object: known fields kept, new fields defaulted', () => {
    const old = { audio: { master: 0.5, music: 0.1, ambience: 0.2, effects: 0.3 }, touchScale: 1.25, touchOpacity: 0.4, reducedMotion: true, showTouchControls: false };
    const s = parseSettings(old);
    expect(s.audio).toEqual(old.audio);
    expect(s.touchScale).toBe(1.25);
    expect(s.reducedMotion).toBe(true);
    expect(s.showTouchControls).toBe(false);
    expect(s.reducedFlash).toBe(false);
    expect(s.uiScale).toBe(1);
    expect(s.interactMode).toBe('tap');
    expect(s.keyBindings).toEqual(DEFAULT_BINDINGS);
  });

  it('clamps ranges and validates enums', () => {
    const s = parseSettings({ uiScale: 9, touchScale: 0.1, touchOpacity: 2, interactMode: 'double', audio: { master: -1 } });
    expect(s.uiScale).toBe(1.4);
    expect(s.touchScale).toBe(0.75);
    expect(s.touchOpacity).toBe(1);
    expect(s.interactMode).toBe('tap');
    expect(s.audio.master).toBe(0);
    expect(parseSettings({ interactMode: 'hold', reducedFlash: true, uiScale: 1.2 })).toMatchObject({ interactMode: 'hold', reducedFlash: true, uiScale: 1.2 });
  });

  it('keeps custom key bindings and drops invalid ones', () => {
    const s = parseSettings({ keyBindings: { attack: 'KeyL', dodge: 'Escape' } });
    expect(s.keyBindings.attack).toBe('KeyL');
    expect(s.keyBindings.dodge).toBe('Space');
  });

  it('round-trips through JSON', () => {
    const custom = { ...DEFAULT_SETTINGS, uiScale: 1.15, keyBindings: { ...DEFAULT_BINDINGS, map: 'KeyN' } };
    expect(parseSettings(JSON.parse(JSON.stringify(custom)))).toEqual(custom);
  });
});
