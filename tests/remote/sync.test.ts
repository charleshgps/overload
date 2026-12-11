import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { bodyWeightId, sessionId, setLogId } from '../../src/db/ids';
import { openLocalDb } from '../../src/db/local';
import { SyncEngine } from '../../src/sync/engine';
import { supabaseRemote } from '../../src/sync/supabase-remote';
import { remoteEnv } from './env';

const env = remoteEnv();

describe.skipIf(!env)('sync against the remote test project', () => {
  const { url, anonKey, serviceKey } = env ?? { url: '', anonKey: '', serviceKey: '' };
  const admin = env
    ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : (null as unknown as SupabaseClient);
  const email = `sync-${randomUUID()}@example.test`;
  const password = `Pw-${randomUUID()}`;
  let userId = '';

  async function device(): Promise<SupabaseClient> {
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    return client;
  }

  beforeAll(async () => {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { locale: 'pt-BR' },
    });
    if (created.error || !created.data.user) throw created.error ?? new Error('createUser failed');
    userId = created.data.user.id;
  });

  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId);
  });

  it('a real round trip between two devices', async () => {
    const c1 = await device();
    const c2 = await device();
    const db1 = await openLocalDb(`remote-sync-1-${randomUUID()}`);
    const db2 = await openLocalDb(`remote-sync-2-${randomUUID()}`);
    const e1 = new SyncEngine(db1, supabaseRemote(c1));
    const e2 = new SyncEngine(db2, supabaseRemote(c2));

    // Device 1 downloads the seeded plan, then logs a weight and one set.
    expect((await e1.run()).state).toBe('synced');
    const we = (await db1.all('workout_exercises')).find((r) => !r.deleted_at);
    expect(we).toBeDefined();
    const date = '2026-12-10';
    const at = new Date().toISOString();
    const base = { user_id: userId, created_at: at, updated_at: at, deleted_at: null };
    const sid = sessionId(userId, date);
    const exId = we!.exercise_id as string;
    const weId = we!.id;
    await db1.put('body_weights', [{ ...base, id: bodyWeightId(userId, date), date, kg: 81.4 }]);
    await db1.put('sessions', [
      { ...base, id: sid, date, workout_id: we!.workout_id as string, mode: 'full', completed_at: null },
    ]);
    await db1.put('set_logs', [
      {
        ...base,
        id: setLogId(sid, weId, exId, 1),
        session_id: sid,
        workout_exercise_id: weId,
        exercise_id: exId,
        set_number: 1,
        kg: 40,
        reps: 10,
        done: true,
      },
    ]);
    expect(await e1.run()).toEqual({ state: 'synced', pending: 0 });

    // Device 2 gets the plan and both new rows.
    expect((await e2.run()).state).toBe('synced');
    const weights = await db2.all('body_weights');
    expect(weights.map((r) => Number(r.kg))).toEqual([81.4]);
    const sets = await db2.all('set_logs');
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({ session_id: sid, set_number: 1, reps: 10, done: true });
    expect(Number(sets[0].kg)).toBe(40);

    // A second run of device 2 finds nothing new.
    await e2.run();
    expect(e2.changed()).toBe(0);
  });

  it('a signed-out client reports auth', async () => {
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const db = await openLocalDb(`remote-sync-out-${randomUUID()}`);
    expect((await new SyncEngine(db, supabaseRemote(client)).run()).state).toBe('auth');
  });
});
