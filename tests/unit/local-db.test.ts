import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import { openLocalDb } from '../../src/db/local';
import type { AnyRow } from '../../src/db/rows';

let n = 0;
const fresh = () => openLocalDb(`test-${++n}-${Math.random()}`);
const row = (id: string, updated_at: string, extra: Record<string, unknown> = {}): AnyRow => ({ id, updated_at, ...extra });

describe('local db', () => {
  it('put marks rows pending and counts them', async () => {
    const db = await fresh();
    await db.put('sessions', [row('a', '2026-12-10T10:00:00.000Z'), row('b', '2026-12-10T10:00:00.000Z')]);
    expect(await db.dirty('sessions')).toHaveLength(2);
    expect(await db.all('sessions')).toHaveLength(2);
    expect(await db.pendingCount()).toBe(2);
    expect(await db.dirty('workouts')).toHaveLength(0);
  });

  it('markClean clears rows that were not edited since', async () => {
    const db = await fresh();
    const r = row('a', '2026-12-10T10:00:00.000Z');
    await db.put('sessions', [r]);
    await db.markClean('sessions', [r]);
    expect(await db.pendingCount()).toBe(0);
    expect((await db.all('sessions'))[0]._dirty).toBe(0);
  });

  it('markClean keeps rows edited after the push started', async () => {
    const db = await fresh();
    const v1 = row('a', '2026-12-10T10:00:00.000Z', { n: 1 });
    await db.put('sessions', [v1]);
    await db.dirty('sessions');
    await db.put('sessions', [row('a', '2026-12-10T10:00:05.000Z', { n: 2 })]);
    await db.markClean('sessions', [v1]);
    expect(await db.pendingCount()).toBe(1);
  });

  it('markClean compares instants, not strings', async () => {
    const db = await fresh();
    await db.put('sessions', [row('a', '2026-12-10T12:00:00.000Z')]);
    await db.markClean('sessions', [row('a', '2026-12-10T12:00:00+00:00')]);
    expect(await db.pendingCount()).toBe(0);
  });

  it('applyRemote keeps a newer pending local edit', async () => {
    const db = await fresh();
    await db.put('sessions', [row('a', '2026-12-10T12:00:00.000Z', { v: 'local' })]);
    const changed = await db.applyRemote('sessions', [row('a', '2026-12-10T11:00:00.000Z', { v: 'remote' })]);
    expect(changed).toBe(0);
    const [r] = await db.all('sessions');
    expect(r.v).toBe('local');
    expect(r._dirty).toBe(1);
  });

  it('applyRemote overwrites older or clean local rows', async () => {
    const db = await fresh();
    const clean = row('a', '2026-12-10T12:00:00.000Z', { v: 'local' });
    await db.put('sessions', [clean]);
    await db.markClean('sessions', [clean]);
    await db.put('sessions', [row('b', '2026-12-10T10:00:00.000Z', { v: 'local' })]);
    const changed = await db.applyRemote('sessions', [
      row('a', '2026-12-10T11:00:00.000Z', { v: 'remote' }),
      row('b', '2026-12-10T11:00:00.000Z', { v: 'remote' }),
      row('c', '2026-12-10T11:00:00.000Z', { v: 'remote' }),
    ]);
    expect(changed).toBe(3);
    const all = await db.all('sessions');
    expect(all.every((r) => r.v === 'remote' && r._dirty === 0)).toBe(true);
    expect(await db.pendingCount()).toBe(0);
  });

  it('applyRemote tie goes to the remote', async () => {
    const db = await fresh();
    await db.put('sessions', [row('a', '2026-12-10T12:00:00.000Z', { v: 'local' })]);
    await db.applyRemote('sessions', [row('a', '2026-12-10T12:00:00.000Z', { v: 'remote' })]);
    const [r] = await db.all('sessions');
    expect(r.v).toBe('remote');
    expect(r._dirty).toBe(0);
  });

  it('applyRemote compares time values, not text (server-style timestamps)', async () => {
    const db = await fresh();
    // Local 12:00:00.500Z is later than remote 12:00:00.123456+00:00, whatever the text order.
    await db.put('sessions', [row('a', '2026-12-10T12:00:00.500Z', { v: 'local' })]);
    expect(await db.applyRemote('sessions', [row('a', '2026-12-10T12:00:00.123456+00:00', { v: 'remote' })])).toBe(0);
    expect((await db.all('sessions'))[0].v).toBe('local');
    // Remote with a later instant wins even though its text sorts lower.
    expect(await db.applyRemote('sessions', [row('a', '2026-12-10T12:00:01+00:00', { v: 'remote' })])).toBe(1);
    expect((await db.all('sessions'))[0].v).toBe('remote');
  });

  it('meta round-trip and clear', async () => {
    const db = await fresh();
    await db.setMeta('cursor:sessions', { at: '2026-12-10T10:00:00.000Z', id: 'x' });
    expect(await db.getMeta('cursor:sessions')).toEqual({ at: '2026-12-10T10:00:00.000Z', id: 'x' });
    expect(await db.getMeta('missing')).toBeUndefined();
    await db.put('sessions', [row('a', '2026-12-10T10:00:00.000Z')]);
    await db.clear();
    expect(await db.all('sessions')).toEqual([]);
    expect(await db.getMeta('cursor:sessions')).toBeUndefined();
    expect(await db.pendingCount()).toBe(0);
  });
});
