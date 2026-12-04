import { renameSync } from 'node:fs';

/**
 * Atomic replace for the JSON file stores (M13-01). On Windows an antivirus scanner can briefly hold the fresh `.tmp` file, so
 * `renameSync` fails intermittently with EPERM/EBUSY/EACCES. Retry a few times with a short backoff; anything else, and the last
 * failure, is rethrown. Synchronous because the stores are.
 */
export const RENAME_RETRYABLE_CODES: readonly string[] = ['EPERM', 'EBUSY', 'EACCES'];
export const RENAME_MAX_ATTEMPTS = 6;

export interface RenameDeps {
  rename: (from: string, to: string) => void;
  sleep: (ms: number) => void;
}

const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

export function renameWithRetry(from: string, to: string, deps: RenameDeps = { rename: renameSync, sleep: sleepSync }): void {
  for (let attempt = 1; ; attempt += 1) {
    try {
      deps.rename(from, to);
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (attempt >= RENAME_MAX_ATTEMPTS || code === undefined || !RENAME_RETRYABLE_CODES.includes(code)) throw err;
      deps.sleep(5 * attempt);
    }
  }
}
