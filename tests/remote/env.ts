import { config } from 'dotenv';

// Secrets for the remote test project live in .env.test (git-ignored), never under the VITE_ prefix.
config({ path: '.env.test', quiet: true });

export interface RemoteEnv {
  url: string;
  anonKey: string;
  serviceKey: string;
}

/** Credentials of the Supabase test project, or null when any of them is missing. */
export function remoteEnv(): RemoteEnv | null {
  const url = process.env.TEST_SUPABASE_URL;
  const anonKey = process.env.TEST_SUPABASE_ANON_KEY;
  const serviceKey = process.env.TEST_SUPABASE_SERVICE_KEY;
  if (!url || !anonKey || !serviceKey) return null;
  return { url, anonKey, serviceKey };
}
