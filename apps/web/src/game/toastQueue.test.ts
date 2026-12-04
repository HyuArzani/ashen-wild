import { describe, expect, it } from 'vitest';
import type { Toast } from './runtime';
import { pushToast } from './toastQueue';

const t = (id: number, text: string, priority = false): Toast => ({ id, text, kind: 'info', ...(priority ? { priority: true } : {}) });

describe('pushToast', () => {
  it('never evicts a priority toast with low-priority ones', () => {
    let list: Toast[] = [t(1, 'Matriarch defeated. Thorn Relic claimed.', true)];
    for (let i = 2; i < 12; i += 1) list = pushToast(list, t(i, `Not ready yet ${i}`)).toasts;
    expect(list.length).toBe(4);
    expect(list[0]?.text).toContain('defeated');
  });
  it('drops the oldest priority toast only when all are priority', () => {
    let list: Toast[] = [];
    for (let i = 1; i <= 5; i += 1) list = pushToast(list, t(i, `boss ${i}`, true)).toasts;
    expect(list.map((x) => x.id)).toEqual([2, 3, 4, 5]);
  });
  it('collapses repeats into a count and reports which toast to re-arm', () => {
    const a = pushToast([], t(1, 'Not ready yet')).toasts;
    const b = pushToast(a, t(2, 'Not ready yet'));
    expect(b.toasts).toHaveLength(1);
    expect(b.toasts[0]?.count).toBe(2);
    expect(b.refreshed).toBe(1);
  });
});
