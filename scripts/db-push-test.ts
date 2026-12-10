import { spawnSync } from 'node:child_process';
import { config } from 'dotenv';

// Portable replacement for `supabase db push --db-url "$TEST_DB_URL"` (cmd.exe does not expand $VAR).
config({ path: '.env.test', quiet: true });

const url = process.env.TEST_DB_URL;
if (!url) {
  console.error('TEST_DB_URL is missing. Set it in .env.test (see .env.test.example) before running db:push:test.');
  process.exit(1);
}

// The URL holds the database password: it is passed as an argument but never printed.
const result = spawnSync('npx', ['supabase', 'db', 'push', '--db-url', url], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
