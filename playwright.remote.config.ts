import { defineConfig } from '@playwright/test';
import { remoteEnv } from './tests/remote/env';

// Builds the app against the Supabase TEST project (from .env.test) into its own folder and port,
// so it never mixes with the regular e2e build. Without .env.test the tests skip and nothing is built.
const env = remoteEnv();

export default defineConfig({
  testDir: 'tests/e2e-remote',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: 'http://localhost:4174', viewport: { width: 390, height: 844 }, locale: 'pt-BR' },
  webServer: env
    ? {
        command: 'npx vite build --outDir dist-remote && npx vite preview --outDir dist-remote --port 4174',
        port: 4174,
        reuseExistingServer: false,
        timeout: 180_000,
        env: { VITE_SUPABASE_URL: env.url, VITE_SUPABASE_ANON_KEY: env.anonKey, VITE_TURNSTILE_SITE_KEY: '' },
      }
    : undefined,
});
