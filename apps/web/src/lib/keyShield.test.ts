import { describe, expect, it } from 'vitest';
import { installKeyShield, shouldShieldKey, type KeyTarget } from './keyShield';

const el = (tagName: string, extra: Partial<KeyTarget> & { role?: string } = {}): KeyTarget => ({ tagName, type: extra.type, isContentEditable: extra.isContentEditable, getAttribute: (n) => (n === 'role' ? (extra.role ?? null) : null) });

describe('shouldShieldKey', () => {
  it('lets Enter and Space reach a focused button, link or summary', () => {
    for (const tag of ['BUTTON', 'A', 'SUMMARY']) {
      expect(shouldShieldKey('Enter', el(tag))).toBe(true);
      expect(shouldShieldKey(' ', el(tag))).toBe(true);
    }
  });

  it('keeps movement and other game keys working while a button is focused', () => {
    for (const key of ['w', 'a', 's', 'd', 'e', 'i', 'b', 'ArrowUp', '1']) expect(shouldShieldKey(key, el('BUTTON'))).toBe(false);
  });

  it('gives text entry controls every key', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) for (const key of ['w', 'e', 'Enter', ' ', 'ArrowLeft', 'Backspace']) expect(shouldShieldKey(key, el(tag, { type: 'text' }))).toBe(true);
    expect(shouldShieldKey('a', el('DIV', { isContentEditable: true }))).toBe(true);
    // a range slider uses the arrow keys
    expect(shouldShieldKey('ArrowRight', el('INPUT', { type: 'range' }))).toBe(true);
  });

  it('leaves Space and Enter to the game when a button was only clicked (not keyboard focused)', () => {
    const clicked: KeyTarget = { tagName: 'BUTTON', matches: () => false };
    expect(shouldShieldKey(' ', clicked)).toBe(false);
    expect(shouldShieldKey('Enter', { ...clicked, matches: () => true })).toBe(true);
    // typing into an input is always the input's
    expect(shouldShieldKey('w', { tagName: 'INPUT', type: 'text', matches: () => false })).toBe(true);
  });

  it('treats checkboxes and ARIA buttons as buttons', () => {
    expect(shouldShieldKey(' ', el('INPUT', { type: 'checkbox' }))).toBe(true);
    expect(shouldShieldKey('w', el('INPUT', { type: 'checkbox' }))).toBe(false);
    expect(shouldShieldKey('Enter', el('DIV', { role: 'button' }))).toBe(true);
    expect(shouldShieldKey('w', el('DIV', { role: 'button' }))).toBe(false);
  });

  it('never blocks Escape or Tab, and ignores everything else', () => {
    expect(shouldShieldKey('Escape', el('INPUT', { type: 'text' }))).toBe(false);
    expect(shouldShieldKey('Escape', el('BUTTON'))).toBe(false);
    expect(shouldShieldKey('Tab', el('BUTTON'))).toBe(false);
    expect(shouldShieldKey('Enter', el('DIV'))).toBe(false);
    expect(shouldShieldKey('Enter', el('CANVAS'))).toBe(false);
    expect(shouldShieldKey('Enter', null)).toBe(false);
  });
});

describe('installKeyShield', () => {
  it('stops shielded keys before the window and removes its listeners', () => {
    const listeners = new Map<string, (e: KeyboardEvent) => void>();
    const doc = { addEventListener: (t: string, f: (e: KeyboardEvent) => void) => listeners.set(t, f), removeEventListener: (t: string) => listeners.delete(t) } as unknown as Document;
    class FakeElement {}
    (globalThis as { Element?: unknown }).Element = FakeElement;
    const button = Object.assign(new FakeElement(), { tagName: 'BUTTON' });
    let stopped = 0;
    const event = (key: string, target: unknown) => ({ key, target, stopPropagation: () => (stopped += 1) }) as unknown as KeyboardEvent;
    const off = installKeyShield(doc);
    listeners.get('keyup')?.(event(' ', button));
    listeners.get('keydown')?.(event('Enter', button));
    listeners.get('keydown')?.(event('w', button));
    expect(stopped).toBe(2);
    off();
    expect(listeners.size).toBe(0);
    delete (globalThis as { Element?: unknown }).Element;
  });
});
