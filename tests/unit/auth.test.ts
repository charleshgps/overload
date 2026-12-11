import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { authErrorKey } from '../../src/auth/screens';
import { deviceUserId, onSignedIn, signOut } from '../../src/auth/session';
import { openLocalDb } from '../../src/db/local';
import { t } from '../../src/i18n';

const at = '2026-12-10T10:00:00.000Z';
const fresh = () => openLocalDb(`auth-${Math.random()}`);

describe('device session', () => {
  it('records the user and keeps the rows of the same user', async () => {
    const db = await fresh();
    expect(await deviceUserId(db)).toBeNull();
    await onSignedIn(db, 'u1');
    await db.put('sessions', [{ id: 's1', updated_at: at }]);
    await onSignedIn(db, 'u1');
    expect(await deviceUserId(db)).toBe('u1');
    expect(await db.all('sessions')).toHaveLength(1);
  });

  it('wipes the device when another user signs in', async () => {
    const db = await fresh();
    await onSignedIn(db, 'u1');
    await db.put('sessions', [{ id: 's1', updated_at: at }]);
    await onSignedIn(db, 'u2');
    expect(await deviceUserId(db)).toBe('u2');
    expect(await db.all('sessions')).toHaveLength(0);
  });

  it('sign out keeps or erases the data', async () => {
    const keep = await fresh();
    await onSignedIn(keep, 'u1');
    await keep.put('sessions', [{ id: 's1', updated_at: at }]);
    await signOut(keep, false);
    expect(await deviceUserId(keep)).toBeNull();
    expect(await keep.all('sessions')).toHaveLength(1);

    const erase = await fresh();
    await onSignedIn(erase, 'u1');
    await erase.put('sessions', [{ id: 's1', updated_at: at }]);
    await signOut(erase, true);
    expect(await deviceUserId(erase)).toBeNull();
    expect(await erase.all('sessions')).toHaveLength(0);
  });
});

describe('another user after signing out', () => {
  it('signing out keeping the data, then another user signs in: the rows are wiped', async () => {
    const db = await fresh();
    await onSignedIn(db, 'u1');
    await db.put('body_weights', [{ id: 'w1', updated_at: at }]);
    await signOut(db, false);
    await onSignedIn(db, 'u2');
    expect(await deviceUserId(db)).toBe('u2');
    expect(await db.all('body_weights')).toHaveLength(0);
  });

  it('the same user signing in again keeps the rows', async () => {
    const db = await fresh();
    await onSignedIn(db, 'u1');
    await db.put('body_weights', [{ id: 'w1', updated_at: at }]);
    await signOut(db, false);
    await onSignedIn(db, 'u1');
    expect(await db.all('body_weights')).toHaveLength(1);
  });
});

describe('auth error messages', () => {
  it('maps known Supabase codes and never shows raw text', () => {
    expect(authErrorKey({ code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' })).toBe('auth.err.credentials');
    expect(authErrorKey({ code: 'email_not_confirmed', status: 400 })).toBe('auth.err.notConfirmed');
    expect(authErrorKey({ code: 'user_already_exists', status: 422 })).toBe('auth.err.exists');
    expect(authErrorKey({ code: 'over_email_send_rate_limit', status: 429 })).toBe('auth.err.rate');
    expect(authErrorKey({ name: 'AuthRetryableFetchError', status: 0 })).toBe('auth.err.network');
    expect(authErrorKey({ code: 'something_new', status: 500, message: 'boom' })).toBe('auth.err.generic');
    for (const k of ['credentials', 'notConfirmed', 'exists', 'rate', 'network', 'generic']) expect(t(`auth.err.${k}`)).not.toBe(`auth.err.${k}`);
  });
});
