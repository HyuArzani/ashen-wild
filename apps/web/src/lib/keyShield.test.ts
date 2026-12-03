import { describe, expect, it } from 'vitest';
import { blurAfterPointerClick, installKeyShield, shouldShieldKey, type KeyTarget } from './keyShield';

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

describe('blurAfterPointerClick (M12-08)', () => {
  const button = (inDialog: boolean) => {
    let blurred = 0;
    const el: KeyTarget = { tagName: 'BUTTON', blur: () => (blurred += 1), closest: (sel: string) => (sel === 'button' ? el : inDialog ? el : null) };
    return { el, blurred: () => blurred };
  };

  it('blurs a toolbar button after a pointer click, so Space dodges again', () => {
    const b = button(false);
    expect(blurAfterPointerClick(1, b.el)).toBe(true);
    expect(b.blurred()).toBe(1);
  });

  it('keeps focus on a keyboard-activated click (detail 0): a Tabbed toolbar button stays operable', () => {
    const b = button(false);
    expect(blurAfterPointerClick(0, b.el)).toBe(false);
    expect(b.blurred()).toBe(0);
  });

  it('keeps focus on buttons inside a dialog, and ignores non-buttons', () => {
    const inside = button(true);
    expect(blurAfterPointerClick(1, inside.el)).toBe(false);
    expect(blurAfterPointerClick(1, { tagName: 'DIV', closest: () => null })).toBe(false);
    expect(blurAfterPointerClick(1, null)).toBe(false);
  });

  it('the rule together: after a mouse click the button is blurred, so no later key can be shielded for it', () => {
    // a blurred button is not the event target of Space: the target is the body, which the shield never touches
    expect(shouldShieldKey(' ', { tagName: 'BODY' })).toBe(false);
    expect(shouldShieldKey('Enter', { tagName: 'CANVAS' })).toBe(false);
  });
});
