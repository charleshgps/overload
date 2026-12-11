import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SyncStatus } from '../../src/sync/engine';
import { startScheduler, type SyncRunner } from '../../src/sync/scheduler';

class FakeEngine implements SyncRunner {
  runs = 0;
  next: SyncStatus = { state: 'synced', pending: 0 };
  delay = 2000;
  hold: Promise<void> | null = null;
  async run(): Promise<SyncStatus> {
    this.runs++;
    if (this.hold) await this.hold;
    return this.next;
  }
  nextRetryDelay(): number {
    return this.delay;
  }
}

let stop: (() => void) | null = null;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  stop?.();
  stop = null;
  vi.useRealTimers();
});

function start(engine: FakeEngine, debounceMs?: number) {
  const s = startScheduler(engine, debounceMs === undefined ? {} : { debounceMs });
  stop = s.stop;
  return s;
}

describe('sync scheduler', () => {
  it('debounces writes', async () => {
    const engine = new FakeEngine();
    const s = start(engine);
    for (let i = 0; i < 5; i++) {
      s.request('write');
      await vi.advanceTimersByTimeAsync(200);
    }
    expect(engine.runs).toBe(0);
    // The wait counts from the last write (200 ms ago).
    await vi.advanceTimersByTimeAsync(2799);
    expect(engine.runs).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.runs).toBe(1);
  });

  it('runs at once on open, online, visible and manual', async () => {
    const engine = new FakeEngine();
    const s = start(engine);
    for (const reason of ['open', 'online', 'visible', 'manual'] as const) {
      const before = engine.runs;
      s.request(reason);
      await vi.advanceTimersByTimeAsync(0);
      expect(engine.runs).toBe(before + 1);
    }
  });

  it('listens to the online and visibilitychange events', async () => {
    const engine = new FakeEngine();
    start(engine);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.runs).toBe(1);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.runs).toBe(2);
  });

  it('retries after an error with the engine delay', async () => {
    const engine = new FakeEngine();
    engine.next = { state: 'error', pending: 1 };
    const s = start(engine);
    s.request('open');
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.runs).toBe(1);
    engine.next = { state: 'synced', pending: 0 };
    await vi.advanceTimersByTimeAsync(1999);
    expect(engine.runs).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(engine.runs).toBe(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(engine.runs).toBe(2);
  });

  it('runs again when asked during a run', async () => {
    const engine = new FakeEngine();
    let release!: () => void;
    engine.hold = new Promise((r) => (release = r));
    const s = start(engine);
    s.request('open');
    await vi.advanceTimersByTimeAsync(0);
    s.request('manual');
    s.request('manual');
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.runs).toBe(1);
    engine.hold = null;
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.runs).toBe(2);
  });

  it('does nothing after stop', async () => {
    const engine = new FakeEngine();
    const s = start(engine);
    s.request('write');
    s.stop();
    s.request('open');
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(engine.runs).toBe(0);
  });
});
