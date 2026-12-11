import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/remote/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // One shared remote project: keep files sequential.
    fileParallelism: false,
  },
});
