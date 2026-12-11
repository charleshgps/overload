// Who is signed in on this device. The meta 'userId' is the source of truth for opening the app,
// so it opens offline and with an expired session; the Supabase session only matters for sync.
import type { LocalDb } from '../db/local';
import { getSupabase } from './client';

const USER = 'userId';

export async function deviceUserId(db: LocalDb): Promise<string | null> {
  return (await db.getMeta<string>(USER)) ?? null;
}

/** Records the user on this device; another user's local rows are wiped first. */
export async function onSignedIn(db: LocalDb, userId: string): Promise<void> {
  const prev = await deviceUserId(db);
  if (prev && prev !== userId) await db.clear();
  await db.setMeta(USER, userId);
}

export async function signOut(db: LocalDb, eraseDevice: boolean): Promise<void> {
  try {
    // 'local' scope: signing out offline must still work.
    await getSupabase()?.auth.signOut({ scope: 'local' });
  } catch {
    /* offline or no session: the device is signed out anyway */
  }
  if (eraseDevice) await db.clear();
  else await db.setMeta(USER, null);
}
