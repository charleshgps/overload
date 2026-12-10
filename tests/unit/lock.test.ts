// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
Object.assign(globalThis, { localStorage: store, sessionStorage: { ...store, clear: () => mem.clear() } });

const lock = await import('../../src/features/auth-local/lock');

beforeEach(() => mem.clear());

describe('local lock', () => {
  it('creates credentials without storing the password', async () => {
    await lock.createAuth('Charles', 'abc123');
    const raw = mem.get('treino-auth') as string;
    expect(raw).not.toContain('abc123');
    expect(lock.getAuth()?.u).toBe('Charles');
  });
  it('verifies user (case-insensitive) and password', async () => {
    await lock.createAuth('Charles', 'abc123');
    expect(await lock.verifyAuth('charles', 'abc123')).toBe(true);
    expect(await lock.verifyAuth('charles', 'wrong')).toBe(false);
    expect(await lock.verifyAuth('other', 'abc123')).toBe(false);
  });
  it('uses a different salt for each account', async () => {
    await lock.createAuth('a1', 'abc123');
    const first = lock.getAuth()?.s;
    await lock.createAuth('a1', 'abc123');
    expect(lock.getAuth()?.s).not.toBe(first);
  });
  it('resets credentials and local data', async () => {
    await lock.createAuth('Charles', 'abc123');
    mem.set('treino-roxo', '{"days":{}}');
    lock.resetAll();
    expect(lock.getAuth()).toBeNull();
    expect(mem.has('treino-roxo')).toBe(false);
  });
});
