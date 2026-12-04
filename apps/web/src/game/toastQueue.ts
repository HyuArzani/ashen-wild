import type { Toast } from './runtime';

export const MAX_TOASTS = 4;

/**
 * Adds a toast to the visible stack (M14-03). An identical toast already showing is collapsed into one (it gets an "x2" count
 * and keeps its place, `refreshed` says which id to re-arm). When the stack is full the oldest low-priority toast is dropped
 * first, so a boss or relic toast is never pushed out by a run of cooldown rejections; only if every toast is high priority does
 * the oldest of them go.
 */
export function pushToast(toasts: readonly Toast[], next: Toast, max = MAX_TOASTS): { toasts: Toast[]; refreshed: number | null } {
  const same = toasts.find((t) => t.text === next.text && t.kind === next.kind);
  if (same) {
    const count = (same.count ?? 1) + 1;
    return { toasts: toasts.map((t) => (t === same ? { ...t, count, priority: same.priority || next.priority } : t)), refreshed: same.id };
  }
  const list = [...toasts, next];
  while (list.length > max) {
    const low = list.findIndex((t) => !t.priority && t !== next);
    list.splice(low >= 0 ? low : 0, 1);
  }
  return { toasts: list, refreshed: null };
}
