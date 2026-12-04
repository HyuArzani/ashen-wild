import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
    // the world generation and sim stress suites take 2-8 s alone; in the full run they share the CPU with
    // argon2 hashing and the M13 50-seed template sweeps and were measured at 19 s, so leave real headroom
    testTimeout: 60_000,
    // setup hooks (route imports, argon2 users) hit the 10 s default under the same load in M14
    hookTimeout: 60_000,
  },
});
