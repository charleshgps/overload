import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { openLocalDb, type LocalDb } from '../../src/db/local';
import type { AnyRow, TableName } from '../../src/db/rows';
import { SyncEngine, PULL_OVERLAP_MS, type Cursor, type SyncStatus } from '../../src/sync/engine';
import { FakeRemote } from './fake-remote';

let n = 0;
const fresh = () => openLocalDb(`sync-${++n}-${Math.random()}`);
const row = (id: string, updated_at: string, extra: Record<string, unknown> = {}): AnyRow => ({ id, updated_at, ...extra });

describe('sync engine', () => {
  it('pushes pending rows and marks them clean', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    await local.put('sessions', [
      row('s1', '2026-12-10T10:00:00.000Z'),
      row('s2', '2026-12-10T10:00:00.000Z'),
      row('s3', '2026-12-10T10:00:00.000Z'),
    ]);
    const engine = new SyncEngine(local, remote);
    const status = await engine.run();
    expect(remote.rows('sessions')).toHaveLength(3);
    expect(await local.pendingCount()).toBe(0);
    expect(status).toEqual({ state: 'synced', pending: 0 });
    expect(engine.status()).toEqual({ state: 'synced', pending: 0 });
    // Local-only and server-only fields never go up.
    const pushed = remote.calls.filter((c) => c.op === 'push').flatMap((c) => c.rows);
    expect(pushed).toHaveLength(3);
    for (const r of pushed) {
      expect(r).not.toHaveProperty('_dirty');
      expect(r).not.toHaveProperty('server_updated_at');
    }
  });

  it('does not send server_updated_at of a pulled row edited locally', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    remote.write('sessions', [row('s1', '2026-12-10T10:00:00.000Z', { mode: 'full' })]);
    const engine = new SyncEngine(local, remote);
    await engine.run();
    const stored = (await local.all('sessions'))[0];
    expect(stored.server_updated_at).toBeDefined();
    const { _dirty: _d, ...plain } = stored;
    await local.put('sessions', [{ ...plain, updated_at: '2026-12-10T11:00:00.000Z', mode: 'short' }]);
    await engine.run();
    const pushed = remote.calls.filter((c) => c.op === 'push').flatMap((c) => c.rows);
    expect(pushed).toHaveLength(1);
    expect(pushed[0]).not.toHaveProperty('server_updated_at');
    expect(pushed[0]).not.toHaveProperty('_dirty');
    expect(remote.rows('sessions')[0].mode).toBe('short');
  });

  it('pulls remote changes and advances the cursor', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    remote.write('sessions', [row('s1', '2026-12-10T10:00:00.000Z'), row('s2', '2026-12-10T10:00:00.000Z')]);
    await new SyncEngine(local, remote).run();
    expect(await local.all('sessions')).toHaveLength(2);
    const last = remote.rows('sessions').find((r) => r.id === 's2')!;
    expect(await local.getMeta<Cursor>('cursor:sessions')).toEqual({ at: last.server_updated_at, id: 's2' });
    expect(await local.pendingCount()).toBe(0);
  });

  it('two devices same day converge', async () => {
    const a = await fresh();
    const b = await fresh();
    const remote = new FakeRemote();
    await a.put('sessions', [row('session-2026-12-10', '2026-12-10T12:00:00.000Z', { mode: 'full' })]);
    await a.put('body_weights', [row('bw-2026-12-10', '2026-12-10T12:00:00.000Z', { kg: 80 })]);
    await b.put('sessions', [row('session-2026-12-10', '2026-12-10T12:05:00.000Z', { mode: 'short' })]);
    await b.put('body_weights', [row('bw-2026-12-10', '2026-12-10T12:05:00.000Z', { kg: 81 })]);
    const ea = new SyncEngine(a, remote);
    const eb = new SyncEngine(b, remote);
    for (let i = 0; i < 2; i++) {
      await ea.run();
      await eb.run();
    }
    for (const db of [a, b]) {
      const [s] = await db.all('sessions');
      const [w] = await db.all('body_weights');
      expect(s.mode).toBe('short');
      expect(s.updated_at).toBe('2026-12-10T12:05:00.000Z');
      expect(w.kg).toBe(81);
      expect(await db.pendingCount()).toBe(0);
    }
    expect(remote.rows('sessions')[0].mode).toBe('short');
  });

  it('two devices converge whichever runs first', async () => {
    const a = await fresh();
    const b = await fresh();
    const remote = new FakeRemote();
    await a.put('sessions', [row('x', '2026-12-10T12:00:00.000Z', { mode: 'full' })]);
    await b.put('sessions', [row('x', '2026-12-10T12:05:00.000Z', { mode: 'short' })]);
    const ea = new SyncEngine(a, remote);
    const eb = new SyncEngine(b, remote);
    for (let i = 0; i < 2; i++) {
      await eb.run();
      await ea.run();
    }
    for (const db of [a, b]) expect((await db.all('sessions'))[0].mode).toBe('short');
  });

  it('stale local edit loses to newer remote', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    remote.write('sessions', [row('s1', '2026-12-10T12:00:00.000Z', { mode: 'short' })]);
    await local.put('sessions', [row('s1', '2026-12-10T11:00:00.000Z', { mode: 'full' })]);
    const status = await new SyncEngine(local, remote).run();
    const [s] = await local.all('sessions');
    expect(s.updated_at).toBe('2026-12-10T12:00:00.000Z');
    expect(s.mode).toBe('short');
    expect(s._dirty).toBe(0);
    expect(status.state).toBe('synced');
  });

  it('push failure keeps rows pending and backs off', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    await local.put('sessions', [
      row('s1', '2026-12-10T10:00:00.000Z'),
      row('s2', '2026-12-10T10:00:00.000Z'),
      row('s3', '2026-12-10T10:00:00.000Z'),
    ]);
    const engine = new SyncEngine(local, remote);
    expect(engine.nextRetryDelay()).toBe(2000);
    remote.failNext(2);
    expect(await engine.run()).toEqual({ state: 'error', pending: 3 });
    expect(await local.pendingCount()).toBe(3);
    expect(engine.nextRetryDelay()).toBe(2000);
    expect((await engine.run()).state).toBe('error');
    expect(engine.nextRetryDelay()).toBe(4000);
    expect(await engine.run()).toEqual({ state: 'synced', pending: 0 });
    expect(engine.nextRetryDelay()).toBe(2000);
  });

  it('retry delay doubles up to 300 s', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const engine = new SyncEngine(local, remote);
    const delays: number[] = [];
    remote.failNext(12);
    for (let i = 0; i < 10; i++) {
      await engine.run();
      delays.push(engine.nextRetryDelay());
    }
    expect(delays).toEqual([2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 300000, 300000]);
  });

  it('cursor only advances after apply', async () => {
    const base = await fresh();
    let applies = 0;
    const local: LocalDb = {
      ...base,
      async applyRemote(table: TableName, rows: AnyRow[]) {
        if (table === 'sessions' && ++applies === 2) throw new Error('disk full');
        return base.applyRemote(table, rows);
      },
    };
    const remote = new FakeRemote();
    remote.write('sessions', [row('a', '2026-12-10T10:00:00.000Z'), row('b', '2026-12-10T10:00:00.000Z')]);
    remote.write('sessions', [row('c', '2026-12-10T10:00:00.000Z'), row('d', '2026-12-10T10:00:00.000Z')]);
    const status = await new SyncEngine(local, remote, { pageSize: 2 }).run();
    expect(status.state).toBe('error');
    const b = remote.rows('sessions').find((r) => r.id === 'b')!;
    expect(await base.getMeta<Cursor>('cursor:sessions')).toEqual({ at: b.server_updated_at, id: 'b' });
    expect((await base.all('sessions')).map((r) => r.id).sort()).toEqual(['a', 'b']);
  });

  it('pagination with equal timestamps', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const at = '2026-12-10T09:00:00.000Z';
    for (let i = 0; i < 1203; i++) {
      const id = `row-${String(i).padStart(4, '0')}`;
      remote.insertRaw('set_logs', { ...row(id, at), server_updated_at: at });
    }
    const engine = new SyncEngine(local, remote, { pageSize: 500 });
    expect((await engine.run()).state).toBe('synced');
    let all = await local.all('set_logs');
    expect(all).toHaveLength(1203);
    expect(new Set(all.map((r) => r.id)).size).toBe(1203);
    const pulls = remote.calls.filter((c) => c.op === 'pull' && c.table === 'set_logs');
    expect(pulls).toHaveLength(3);
    // A later run re-reads the overlap window and still ends with every row exactly once.
    expect((await engine.run()).state).toBe('synced');
    all = await local.all('set_logs');
    expect(all).toHaveLength(1203);
    expect(new Set(all.map((r) => r.id)).size).toBe(1203);
    expect(await local.getMeta<Cursor>('cursor:set_logs')).toEqual({ at, id: 'row-1202' });
  });

  it('late commit inside overlap window is pulled', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    remote.write('sessions', [row('s1', '2026-12-10T10:00:00.000Z'), row('s2', '2026-12-10T10:00:00.000Z')]);
    const engine = new SyncEngine(local, remote);
    await engine.run();
    const cursor = (await local.getMeta<Cursor>('cursor:sessions'))!;
    const late = new Date(Date.parse(cursor.at) - 10_000).toISOString();
    remote.insertRaw('sessions', { ...row('s0-late', '2026-12-10T10:00:00.000Z'), server_updated_at: late });
    remote.calls.length = 0;
    await engine.run();
    expect((await local.all('sessions')).map((r) => r.id).sort()).toEqual(['s0-late', 's1', 's2']);
    const first = remote.calls.find((c) => c.op === 'pull' && c.table === 'sessions')!;
    expect(first.after).toEqual({ at: new Date(Date.parse(cursor.at) - PULL_OVERLAP_MS).toISOString(), id: '' });
    expect(PULL_OVERLAP_MS).toBe(30_000);
    // The stored cursor stays the exact last row.
    expect(await local.getMeta<Cursor>('cursor:sessions')).toEqual(cursor);
  });

  it('parents are pushed before children', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const t = '2026-12-10T10:00:00.000Z';
    await local.put('set_logs', [row('l1', t)]);
    await local.put('workout_exercises', [row('we1', t)]);
    await local.put('sessions', [row('s1', t)]);
    await local.put('workouts', [row('w1', t)]);
    await local.put('exercise_translations', [row('tr1', t)]);
    await new SyncEngine(local, remote).run();
    const order = remote.calls.filter((c) => c.op === 'push').map((c) => c.table);
    expect(order).toEqual(['workouts', 'workout_exercises', 'sessions', 'set_logs']);
    // Pull-only table is never pushed.
    expect(order).not.toContain('exercise_translations');
  });

  it('pushes in batches of 200', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const t = '2026-12-10T10:00:00.000Z';
    await local.put('set_logs', Array.from({ length: 450 }, (_, i) => row(`l${i}`, t)));
    await new SyncEngine(local, remote).run();
    const sizes = remote.calls.filter((c) => c.op === 'push').map((c) => c.rows.length);
    expect(sizes).toEqual([200, 200, 50]);
    expect(await local.pendingCount()).toBe(0);
  });

  it('auth error sets state auth and does not retry in a loop', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    await local.put('sessions', [row('s1', '2026-12-10T10:00:00.000Z')]);
    remote.failAuth();
    const engine = new SyncEngine(local, remote);
    expect(await engine.run()).toEqual({ state: 'auth', pending: 1 });
    expect(remote.calls).toHaveLength(1);
    expect(engine.nextRetryDelay()).toBe(2000);
    await engine.run();
    expect(engine.nextRetryDelay()).toBe(2000);
  });

  it('offline does not call the remote', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    await local.put('sessions', [row('s1', '2026-12-10T10:00:00.000Z'), row('s2', '2026-12-10T10:00:00.000Z')]);
    const engine = new SyncEngine(local, remote, { isOnline: () => false });
    expect(await engine.run()).toEqual({ state: 'offline', pending: 2 });
    expect(remote.calls).toHaveLength(0);
    expect(engine.nextRetryDelay()).toBe(2000);
  });

  it('run is not reentrant', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    await local.put('sessions', [row('s1', '2026-12-10T10:00:00.000Z')]);
    const engine = new SyncEngine(local, remote);
    const p1 = engine.run();
    const p2 = engine.run();
    expect(p2).toBe(p1);
    await Promise.all([p1, p2]);
    expect(remote.calls.filter((c) => c.op === 'push')).toHaveLength(1);
    expect(remote.calls.filter((c) => c.op === 'pull')).toHaveLength(8);
    // After it settles, a new run starts a new sequence.
    await engine.run();
    expect(remote.calls.filter((c) => c.op === 'pull')).toHaveLength(16);
  });

  it('notifies subscribers on every state change', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    await local.put('sessions', [row('s1', '2026-12-10T10:00:00.000Z')]);
    let online = false;
    const engine = new SyncEngine(local, remote, { isOnline: () => online });
    const seen: SyncStatus[] = [];
    const off = engine.subscribe((s) => seen.push(s));
    await engine.run();
    online = true;
    remote.failNext(1);
    await engine.run();
    await engine.run();
    off();
    await engine.run();
    expect(seen).toEqual([
      { state: 'offline', pending: 1 },
      { state: 'error', pending: 1 },
      { state: 'synced', pending: 0 },
    ]);
  });

  it('reports how many stored rows the last run changed', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const engine = new SyncEngine(local, remote);
    await engine.run();
    expect(engine.changed()).toBe(0);
    remote.write('sessions', [row('s1', '2026-12-10T10:00:00.000Z'), row('s2', '2026-12-10T10:00:00.000Z')]);
    await engine.run();
    expect(engine.changed()).toBe(2);
    await engine.run();
    expect(engine.changed()).toBe(0);
  });

  it('a local write after a sync shows as pending at once', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const engine = new SyncEngine(local, remote);
    await engine.run();
    const seen: SyncStatus[] = [];
    engine.subscribe((s) => seen.push(s));
    await local.put('sessions', [row('s1', '2026-12-10T10:00:00.000Z')]);
    expect(await engine.refreshPending()).toEqual({ state: 'pending', pending: 1 });
    expect(seen).toEqual([{ state: 'pending', pending: 1 }]);
    // No change: no new notification.
    await engine.refreshPending();
    expect(seen).toHaveLength(1);
    await engine.run();
    expect(engine.status()).toEqual({ state: 'synced', pending: 0 });
  });

  it('refreshPending keeps offline, error and auth states', async () => {
    const local = await fresh();
    const remote = new FakeRemote();
    const engine = new SyncEngine(local, remote, { isOnline: () => false });
    await engine.run();
    await local.put('sessions', [row('s1', '2026-12-10T10:00:00.000Z')]);
    expect(await engine.refreshPending()).toEqual({ state: 'offline', pending: 1 });
  });
});
