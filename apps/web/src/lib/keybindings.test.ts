import { describe, expect, it } from 'vitest';
import { BINDING_ACTIONS, DEFAULT_BINDINGS, actionForCode, isBindableCode, isBindingConflict, keyLabel, rebind, resolveBindings, toPhaserKeyCode } from './keybindings';

describe('key bindings', () => {
  it('defaults are unique and match the README controls', () => {
    expect(new Set(Object.values(DEFAULT_BINDINGS)).size).toBe(BINDING_ACTIONS.length);
    expect(DEFAULT_BINDINGS).toMatchObject({ moveUp: 'KeyW', attack: 'KeyJ', dodge: 'Space', interact: 'KeyE', ability: 'KeyQ', map: 'KeyM', inventory: 'KeyI', craft: 'KeyC', skills: 'KeyK', hotbar1: 'Digit1', hotbar5: 'Digit5', rotate: 'KeyR', confirm: 'Enter' });
  });

  it('resolveBindings fills missing and invalid entries with defaults', () => {
    expect(resolveBindings(undefined)).toEqual(DEFAULT_BINDINGS);
    expect(resolveBindings({ attack: 'KeyL', dodge: 42, map: 'Escape', unknown: 'KeyZ' })).toEqual({ ...DEFAULT_BINDINGS, attack: 'KeyL' });
  });

  it('resolveBindings resolves stored conflicts in favour of the default binding', () => {
    // attack stored on E collides with interact's default E: attack reverts
    expect(resolveBindings({ attack: 'KeyE' })).toEqual(DEFAULT_BINDINGS);
    // a swap stored by the panel is kept as is
    expect(resolveBindings({ attack: 'KeyE', interact: 'KeyJ' })).toMatchObject({ attack: 'KeyE', interact: 'KeyJ' });
    // two customised actions on one key: the later one reverts
    const r = resolveBindings({ attack: 'KeyL', dodge: 'KeyL' });
    expect(r.attack).toBe('KeyL');
    expect(r.dodge).toBe('Space');
  });

  it('isBindingConflict and rebind swap keys instead of leaving an action unbound', () => {
    expect(isBindingConflict(DEFAULT_BINDINGS, 'attack', 'KeyE')).toBe('interact');
    expect(isBindingConflict(DEFAULT_BINDINGS, 'attack', 'KeyJ')).toBeNull();
    const next = rebind(DEFAULT_BINDINGS, 'attack', 'KeyE');
    expect(next.attack).toBe('KeyE');
    expect(next.interact).toBe('KeyJ');
    expect(actionForCode(next, 'KeyE')).toBe('attack');
    expect(actionForCode(next, 'KeyZ')).toBeNull();
  });

  it('rejects reserved and malformed codes', () => {
    expect(isBindableCode('Escape')).toBe(false);
    expect(isBindableCode('ShiftLeft')).toBe(false);
    expect(isBindableCode('')).toBe(false);
    expect(isBindableCode('Key W')).toBe(false);
    expect(isBindableCode('KeyW')).toBe(true);
    expect(isBindableCode('F5')).toBe(true);
  });

  it('labels and Phaser key codes', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('Digit3')).toBe('3');
    expect(keyLabel('Space')).toBe('Space');
    expect(keyLabel('ArrowUp')).toBe('Up arrow');
    expect(toPhaserKeyCode('KeyW')).toBe(87);
    expect(toPhaserKeyCode('Digit1')).toBe(49);
    expect(toPhaserKeyCode('Space')).toBe(32);
    expect(toPhaserKeyCode('Enter')).toBe(13);
    expect(toPhaserKeyCode('ArrowUp')).toBe(38);
    expect(toPhaserKeyCode('F5')).toBe(116);
    expect(toPhaserKeyCode('Numpad7')).toBe(103);
    expect(toPhaserKeyCode('MediaPlayPause')).toBeNull();
  });
});
