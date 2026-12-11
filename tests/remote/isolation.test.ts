import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { remoteEnv } from './env';

const env = remoteEnv();

interface TestUser {
  id: string;
  client: SupabaseClient;
}

describe.skipIf(!env)('isolation between users on the remote test project', () => {
  // The describe body still runs when skipped, so nothing here may need the credentials until a hook runs.
  const { url, anonKey, serviceKey } = env ?? { url: '', anonKey: '', serviceKey: '' };
  const admin = env
    ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    : (null as unknown as SupabaseClient);
  const password = `Pw-${randomUUID()}`;
  let a: TestUser;
  let b: TestUser;

  async function createUser(label: string): Promise<TestUser> {
    const email = `isolation-${label}-${randomUUID()}@example.test`;
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { locale: 'pt-BR' },
    });
    if (created.error || !created.data.user) throw created.error ?? new Error('createUser failed');
    const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    return { id: created.data.user.id, client };
  }

  beforeAll(async () => {
    a = await createUser('a');
    b = await createUser('b');
  });

  afterAll(async () => {
    for (const u of [a, b]) {
      if (u) await admin.auth.admin.deleteUser(u.id);
    }
  });

  async function workoutIds(u: TestUser): Promise<string[]> {
    const { data, error } = await u.client.from('workouts').select('id');
    expect(error).toBeNull();
    return (data ?? []).map((r) => r.id as string);
  }

  it('each user sees only their own workouts', async () => {
    const idsA = await workoutIds(a);
    const idsB = await workoutIds(b);
    expect(idsA).toHaveLength(5);
    expect(idsB).toHaveLength(5);
    expect(idsA.filter((id) => idsB.includes(id))).toEqual([]);
  });

  it('a user cannot read, update or insert rows of another user', async () => {
    const [foreignId] = await workoutIds(b);

    const read = await a.client.from('workouts').select('id').eq('id', foreignId);
    expect(read.error).toBeNull();
    expect(read.data).toHaveLength(0);

    const upd = await a.client.from('workouts').update({ name: 'hacked' }).eq('id', foreignId).select('id');
    expect(upd.data ?? []).toHaveLength(0);
    const check = await admin.from('workouts').select('name').eq('id', foreignId).single();
    expect(check.data?.name).not.toBe('hacked');

    const ins = await a.client.from('workouts').insert({ user_id: b.id, name: 'planted' });
    expect(ins.error).not.toBeNull();
  });

  it('a user cannot reference another user workout in a session', async () => {
    const [foreignId] = await workoutIds(b);
    const { error } = await a.client
      .from('sessions')
      .insert({ id: randomUUID(), user_id: a.id, date: '2026-01-01', workout_id: foreignId });
    expect(error?.message).toContain('foreign row of another user');
  });

  it('client cannot delete rows', async () => {
    const before = await workoutIds(a);
    await a.client.from('workouts').delete().eq('user_id', a.id);
    const after = await workoutIds(a);
    expect(after.sort()).toEqual(before.sort());
  });

  it('upsert keeps the newest updated_at', async () => {
    const id = randomUUID();
    const row = { id, user_id: a.id, date: '2026-02-02' };
    const newer = await a.client
      .from('body_weights')
      .upsert({ ...row, kg: 80, updated_at: '2026-02-02T12:00:00Z' });
    expect(newer.error).toBeNull();
    const older = await a.client
      .from('body_weights')
      .upsert({ ...row, kg: 70, updated_at: '2026-02-02T08:00:00Z' });
    expect(older.error).toBeNull();
    const { data, error } = await a.client.from('body_weights').select('kg, updated_at').eq('id', id).single();
    expect(error).toBeNull();
    expect(Number(data?.kg)).toBe(80);
    expect(new Date(data!.updated_at as string).toISOString()).toBe('2026-02-02T12:00:00.000Z');
  });

  it(
    'the service role key is not in the built app',
    () => {
      // Always build fresh so a stale dist cannot pass.
      execSync('npm run build', { stdio: 'pipe' });
      const files = listFiles('dist');
      expect(files.length).toBeGreaterThan(0);
      // Boolean assertions with fixed messages: a failure must never print the key or a bundle.
      const leaked = files.filter((f) => readFileSync(f, 'utf8').includes(serviceKey));
      expect(leaked.length === 0, 'service role key found in the built app').toBe(true);
    },
    300_000,
  );
});

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listFiles(`${dir}/${e.name}`) : [`${dir}/${e.name}`],
  );
}
