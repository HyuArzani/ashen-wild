import { describe, expect, it } from 'vitest';
import { RENAME_MAX_ATTEMPTS, renameWithRetry } from './atomic-rename';

const fail = (code: string): Error => Object.assign(new Error(`${code}: boom`), { code });

describe('renameWithRetry', () => {
  it('retries EPERM, EBUSY and EACCES with a growing backoff, then succeeds', () => {
    for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
      let calls = 0;
      const sleeps: number[] = [];
      renameWithRetry('a.tmp', 'a', { rename: () => { calls += 1; if (calls <= 3) throw fail(code); }, sleep: (ms) => sleeps.push(ms) });
      expect(calls).toBe(4);
      expect(sleeps).toEqual([5, 10, 15]);
    }
  });

  it('rethrows after the last attempt when it always fails', () => {
    let calls = 0;
    expect(() => renameWithRetry('a.tmp', 'a', { rename: () => { calls += 1; throw fail('EPERM'); }, sleep: () => {} })).toThrow(/EPERM/);
    expect(calls).toBe(RENAME_MAX_ATTEMPTS);
  });

  it('rethrows other errors at once without retrying', () => {
    let calls = 0;
    expect(() => renameWithRetry('a.tmp', 'a', { rename: () => { calls += 1; throw fail('ENOENT'); }, sleep: () => {} })).toThrow(/ENOENT/);
    expect(calls).toBe(1);
    calls = 0;
    expect(() => renameWithRetry('a.tmp', 'a', { rename: () => { calls += 1; throw new Error('no code'); }, sleep: () => {} })).toThrow(/no code/);
    expect(calls).toBe(1);
  });

  it('really renames with the default dependencies', async () => {
    const { mkdtempSync, writeFileSync, readFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'ashen-rename-'));
    try {
      writeFileSync(join(dir, 'x.tmp'), 'new');
      writeFileSync(join(dir, 'x'), 'old');
      renameWithRetry(join(dir, 'x.tmp'), join(dir, 'x'));
      expect(readFileSync(join(dir, 'x'), 'utf8')).toBe('new');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
