import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'tools/**/*.test.ts'],
    environment: 'node',
    // the world generation and sim stress suites take 2-4 s alone and share the CPU with argon2 hashing
    testTimeout: 20_000,
  },
});
