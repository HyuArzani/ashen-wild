/**
 * One shared rule for keys typed while focus is on a HUD control (M12-03).
 * Phaser captures every bound key on `window` (preventDefault), which also swallowed Enter and Space on focused
 * buttons and every key typed into inputs. `installKeyShield` stops those events at `document` (bubble), after React and
 * the dialogs' own capture handlers have seen them and before Phaser's window listener does. It never calls preventDefault,
 * so the browser still activates the button, and it never blocks Escape (back/close) or Tab.
 */

/** The parts of an element the rule reads; a DOM element satisfies it. */
export interface KeyTarget {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute?(name: string): string | null;
  matches?(selector: string): boolean;
}

/**
 * Buttons keep the game's Space and Enter when they were only clicked (the browser leaves focus on a clicked toolbar button, and Space must still dodge).
 * They take them when focus is keyboard-driven (`:focus-visible`), which is how a keyboard user reaches a panel button.
 */
function keyboardFocused(target: KeyTarget): boolean {
  try {
    return target.matches ? target.matches(':focus-visible') : true;
  } catch {
    return true;
  }
}

const TEXT_ENTRY = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
const BUTTON_LIKE = new Set(['BUTTON', 'A', 'SUMMARY']);
const BUTTON_ROLES = new Set(['button', 'tab', 'checkbox', 'switch', 'menuitem', 'link', 'option']);
/** Input types that behave like buttons: only Enter and Space belong to them. */
const BUTTON_INPUTS = new Set(['button', 'submit', 'reset', 'checkbox', 'radio']);

/** True when the game must not see this key because a DOM control owns it. */
export function shouldShieldKey(key: string, target: KeyTarget | null): boolean {
  if (!target || key === 'Escape' || key === 'Tab') return false;
  const tag = (target.tagName ?? '').toUpperCase();
  const activation = key === 'Enter' || key === ' ' || key === 'Spacebar';
  if (TEXT_ENTRY.has(tag)) {
    // checkbox and radio inputs, buttons: activation keys only; text, range, select, textarea: every key
    return tag === 'INPUT' && BUTTON_INPUTS.has((target.type ?? '').toLowerCase()) ? activation && keyboardFocused(target) : true;
  }
  if (target.isContentEditable === true) return true;
  if (BUTTON_LIKE.has(tag)) return activation && keyboardFocused(target);
  const role = target.getAttribute?.('role');
  return !!role && BUTTON_ROLES.has(role) && activation && keyboardFocused(target);
}

/** Registers the shield on `doc`; returns the cleanup. */
export function installKeyShield(doc: Document = document): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (shouldShieldKey(e.key, e.target instanceof Element ? e.target : null)) e.stopPropagation();
  };
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('keyup', onKey);
  return () => {
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('keyup', onKey);
  };
}
