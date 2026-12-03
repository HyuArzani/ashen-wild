/**
 * Remappable desktop controls (02 §15). Bindings are `KeyboardEvent.code`
 * strings ("KeyW", "Space", "Digit1") so layouts other than QWERTY still map
 * to physical keys. Pure helpers only; the scene consumes `toPhaserKeyCode`.
 * Arrow keys always move in addition to the bound movement keys.
 */

export const BINDING_ACTIONS = [
  'moveUp',
  'moveDown',
  'moveLeft',
  'moveRight',
  'attack',
  'dodge',
  'interact',
  'ability',
  'map',
  'inventory',
  'craft',
  'skills',
  'satchel',
  'hotbar1',
  'hotbar2',
  'hotbar3',
  'hotbar4',
  'hotbar5',
  'rotate',
  'confirm',
] as const;

export type BindingAction = (typeof BINDING_ACTIONS)[number];

export type KeyBindings = Record<BindingAction, string>;

export const DEFAULT_BINDINGS: Readonly<KeyBindings> = {
  moveUp: 'KeyW',
  moveDown: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  attack: 'KeyJ',
  dodge: 'Space',
  interact: 'KeyE',
  ability: 'KeyQ',
  map: 'KeyM',
  inventory: 'KeyI',
  craft: 'KeyC',
  skills: 'KeyK',
  satchel: 'KeyB',
  hotbar1: 'Digit1',
  hotbar2: 'Digit2',
  hotbar3: 'Digit3',
  hotbar4: 'Digit4',
  hotbar5: 'Digit5',
  rotate: 'KeyR',
  confirm: 'Enter',
};

export const BINDING_LABELS: Readonly<Record<BindingAction, string>> = {
  moveUp: 'Move up',
  moveDown: 'Move down',
  moveLeft: 'Move left',
  moveRight: 'Move right',
  attack: 'Attack',
  dodge: 'Dodge',
  interact: 'Interact / gather',
  ability: 'Ability',
  map: 'Map',
  inventory: 'Inventory',
  craft: 'Crafting',
  skills: 'Skills',
  satchel: 'Satchel (online)',
  hotbar1: 'Hotbar 1',
  hotbar2: 'Hotbar 2',
  hotbar3: 'Hotbar 3',
  hotbar4: 'Hotbar 4',
  hotbar5: 'Hotbar 5',
  rotate: 'Rotate (building)',
  confirm: 'Place (building)',
};

/** Keys the game never binds: Escape is the fixed back/settings key, and modifiers cannot be bound alone. */
const RESERVED_CODES: ReadonlySet<string> = new Set(['Escape', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'Tab', 'CapsLock']);

const CODE_PATTERN = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

/** True when `code` is a plausible `KeyboardEvent.code` that the game accepts as a binding. */
export function isBindableCode(code: unknown): code is string {
  return typeof code === 'string' && CODE_PATTERN.test(code) && !RESERVED_CODES.has(code);
}

/**
 * Merges stored bindings over the defaults. Invalid values fall back to the
 * default; when two actions end up on one key, the customised one reverts to
 * its default (repeated until no conflicts remain, which terminates because
 * every pass removes a customisation and the defaults are unique).
 */
export function resolveBindings(stored: unknown): KeyBindings {
  const raw = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const result = { ...DEFAULT_BINDINGS };
  for (const action of BINDING_ACTIONS) {
    const code = raw[action];
    if (isBindableCode(code)) result[action] = code;
  }
  for (let pass = 0; pass < BINDING_ACTIONS.length; pass += 1) {
    let changed = false;
    for (const action of BINDING_ACTIONS) {
      const conflict = isBindingConflict(result, action, result[action]);
      if (conflict === null) continue;
      const actionIsDefault = result[action] === DEFAULT_BINDINGS[action];
      const conflictIsDefault = result[conflict] === DEFAULT_BINDINGS[conflict];
      const later = BINDING_ACTIONS.indexOf(action) > BINDING_ACTIONS.indexOf(conflict) ? action : conflict;
      const loser = actionIsDefault ? conflict : conflictIsDefault ? action : later;
      result[loser] = DEFAULT_BINDINGS[loser];
      changed = true;
    }
    if (!changed) break;
  }
  return result;
}

/** Returns the other action already using `code`, or null when binding it to `action` is conflict-free. */
export function isBindingConflict(bindings: KeyBindings, action: BindingAction, code: string): BindingAction | null {
  for (const other of BINDING_ACTIONS) {
    if (other !== action && bindings[other] === code) return other;
  }
  return null;
}

/** Binds `code` to `action`; when another action held it, the two swap so nothing is left unbound. */
export function rebind(bindings: KeyBindings, action: BindingAction, code: string): KeyBindings {
  const conflict = isBindingConflict(bindings, action, code);
  const next = { ...bindings, [action]: code };
  if (conflict) next[conflict] = bindings[action];
  return next;
}

export function actionForCode(bindings: KeyBindings, code: string): BindingAction | null {
  for (const action of BINDING_ACTIONS) if (bindings[action] === code) return action;
  return null;
}

const SPECIAL_LABELS: Readonly<Record<string, string>> = {
  Space: 'Space',
  Enter: 'Enter',
  ArrowUp: 'Up arrow',
  ArrowDown: 'Down arrow',
  ArrowLeft: 'Left arrow',
  ArrowRight: 'Right arrow',
  Backspace: 'Backspace',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

/** Human label for a key code: "KeyW" -> "W", "Digit1" -> "1", "Space" -> "Space". */
export function keyLabel(code: string): string {
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return SPECIAL_LABELS[code] ?? code;
}

const PHASER_SPECIAL: Readonly<Record<string, number>> = {
  Space: 32,
  Enter: 13,
  Backspace: 8,
  ArrowUp: 38,
  ArrowDown: 40,
  ArrowLeft: 37,
  ArrowRight: 39,
  Backquote: 192,
  Minus: 189,
  Equal: 187,
  BracketLeft: 219,
  BracketRight: 221,
  Backslash: 220,
  Semicolon: 186,
  Quote: 222,
  Comma: 188,
  Period: 190,
  Slash: 191,
  Insert: 45,
  Delete: 46,
  Home: 36,
  End: 35,
  PageUp: 33,
  PageDown: 34,
};

/**
 * Legacy `keyCode` for a `KeyboardEvent.code`, which is what
 * `Phaser.Input.Keyboard.KeyCodes` and `keyboard.addKey(number)` use.
 * Null for codes Phaser cannot address (the scene then skips the binding).
 */
export function toPhaserKeyCode(code: string): number | null {
  if (code.startsWith('Key') && code.length === 4) return code.charCodeAt(3);
  if (code.startsWith('Digit') && code.length === 6) return code.charCodeAt(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return 111 + Number(code.slice(1));
  if (/^Numpad[0-9]$/.test(code)) return 96 + Number(code.slice(6));
  return PHASER_SPECIAL[code] ?? null;
}
