// Who is signed in on this device. The meta 'userId' is the source of truth for opening the app,
// so it opens offline and with an expired session; the Supabase session only matters for sync.
import type { LocalDb } from '../db/local';
import { getSupabase } from './client';

const USER = 'userId';
// Kept after "sign out and keep the data": whose rows are still on the device.
const LAST_USER = 'lastUserId';

export async function deviceUserId(db: LocalDb): Promise<string | null> {
  return (await db.getMeta<string>(USER)) ?? null;
}

/**
 * Records the user on this device. Rows of another user, signed in now or signed out keeping
 * the data, are wiped first: they must never show to, or be pushed for, someone else.
 */
export async function onSignedIn(db: LocalDb, userId: string): Promise<void> {
  const prev = (await deviceUserId(db)) ?? (await db.getMeta<string>(LAST_USER)) ?? null;
  if (prev && prev !== userId) await db.clear();
  await db.setMeta(USER, userId);
  await db.setMeta(LAST_USER, userId);
}

export async function signOut(db: LocalDb, eraseDevice: boolean): Promise<void> {
  try {
    // 'local' scope: signing out offline must still work.
    await getSupabase()?.auth.signOut({ scope: 'local' });
  } catch {
    /* offline or no session: the device is signed out anyway */
  }
  if (eraseDevice) await db.clear();
  else {
    const prev = await deviceUserId(db);
    if (prev) await db.setMeta(LAST_USER, prev);
    await db.setMeta(USER, null);
  }
}
