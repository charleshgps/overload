import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/overload/',
  build: {
    // Lightning CSS folds `font-stretch: 112%` into the `font` shorthand as a percentage,
    // which browsers reject (the text falls back to a serif font). esbuild keeps them apart.
    cssMinify: 'esbuild',
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
  },
});
