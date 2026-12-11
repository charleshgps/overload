import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/overload/',
  build: {
    // Lightning CSS folds `font-stretch: 112%` into the `font` shorthand as a percentage,
    // which browsers reject (the text falls back to a serif font). esbuild keeps them apart.
    cssMinify: 'esbuild',
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-180.png'],
      manifest: {
        name: 'Overload',
        short_name: 'Overload',
        start_url: '/overload/',
        scope: '/overload/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#1d1745',
        theme_color: '#1d1745',
        lang: 'pt-BR',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,png,woff2,webmanifest}'], navigateFallback: '/overload/index.html' },
    }),
  ],
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts', 'tests/db/**/*.test.ts'] },
});
