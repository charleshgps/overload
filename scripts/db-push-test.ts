import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

// Portable replacement for `supabase db push --db-url "$TEST_DB_URL"` (cmd.exe does not expand $VAR).
config({ path: '.env.test', quiet: true });

const url = process.env.TEST_DB_URL;
if (!url) {
  console.error('TEST_DB_URL is missing. Set it in .env.test (see .env.test.example) before running db:push:test.');
  process.exit(1);
}

// The URL holds the database password: it is never printed. No shell is involved (cmd.exe would split
// the URL at characters such as & | ^), so it reaches the CLI as a single argument.
const cli = fileURLToPath(new URL('../node_modules/supabase/dist/supabase.js', import.meta.url));
const result = spawnSync(process.execPath, [cli, 'db', 'push', '--db-url', url], { stdio: 'inherit', shell: false });
if (result.error) {
  console.error(`Could not run the Supabase CLI: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
