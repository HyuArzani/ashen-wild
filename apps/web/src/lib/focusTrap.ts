/** Index of the control to focus after Tab (or Shift+Tab) inside a dialog with `count` controls; `current` is -1 when focus is outside them. */
export function nextTrapIndex(count: number, current: number, shift: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return shift ? count - 1 : 0;
  return shift ? (current - 1 + count) % count : (current + 1) % count;
}
