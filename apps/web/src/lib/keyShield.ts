/**
 * One shared rule for keys typed while focus is on a HUD control (M12-03).
 * Phaser captures every bound key on `window` (preventDefault), which also swallowed Enter and Space on focused
 * buttons and every key typed into inputs. `installKeyShield` stops those events at `document` (bubble), after React and
 * the dialogs' own capture handlers have seen them and before Phaser's window listener does. It never calls preventDefault,
 * so the browser still activates the button, and it never blocks Escape (back/close) or Tab.
 *
 * THE RULE (M12-08): a focused button owns Enter and Space, and text inputs own every key but Escape and Tab; because a pointer
 * click on a HUD button blurs it right away (`blurAfterPointerClick`), a focused button always means keyboard-driven focus, so
 * after a mouse click, Space and Enter still reach the game (dodge, place) whatever key is pressed next.
 */

/** The parts of an element the rule reads; a DOM element satisfies it. */
export interface KeyTarget {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute?(name: string): string | null;
  closest?(selector: string): KeyTarget | null;
  blur?(): void;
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
    return tag === 'INPUT' && BUTTON_INPUTS.has((target.type ?? '').toLowerCase()) ? activation : true;
  }
  if (target.isContentEditable === true) return true;
  if (BUTTON_LIKE.has(tag)) return activation;
  const role = target.getAttribute?.('role');
  return !!role && BUTTON_ROLES.has(role) && activation;
}

const DIALOGS = '[role="dialog"], [role="alertdialog"]';

/**
 * A click that came from a pointer (`detail > 0`; a keyboard-activated click has 0) on a HUD button outside any dialog blurs it,
 * so the browser's leftover focus never captures the game's Space and Enter. Buttons inside a dialog keep focus: the dialog's
 * own keyboard handling and focus return (M12-10) depend on it. Returns whether it blurred.
 */
export function blurAfterPointerClick(detail: number, target: KeyTarget | null): boolean {
  if (detail <= 0 || !target?.closest) return false;
  const button = target.closest('button');
  if (!button || !button.blur || target.closest(DIALOGS)) return false;
  button.blur();
  return true;
}

/** Registers the shield on `doc`; returns the cleanup. */
export function installKeyShield(doc: Document = document): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (shouldShieldKey(e.key, e.target instanceof Element ? e.target : null)) e.stopPropagation();
  };
  doc.addEventListener('keydown', onKey);
  doc.addEventListener('keyup', onKey);
  const onClick = (e: MouseEvent): void => {
    blurAfterPointerClick(e.detail, e.target instanceof Element ? e.target : null);
  };
  doc.addEventListener('click', onClick);
  return () => {
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('keydown', onKey);
    doc.removeEventListener('keyup', onKey);
  };
}
