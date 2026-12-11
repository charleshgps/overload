// Decides when the sync engine runs: at once on open, reconnect, return to the app and tap;
// a burst of local writes waits for a quiet moment; an error is retried with the engine's backoff.
import type { SyncStatus } from './engine';

export type SyncReason = 'open' | 'online' | 'visible' | 'write' | 'manual';

export interface SyncRunner {
  run(): Promise<SyncStatus>;
  nextRetryDelay(): number;
}

export interface Scheduler {
  request(reason: SyncReason): void;
  stop(): void;
}

export function startScheduler(engine: SyncRunner, opts: { debounceMs?: number } = {}): Scheduler {
  const debounceMs = opts.debounceMs ?? 3000;
  let writeTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  // A request during a run: rows written after their table was pushed would wait for the next trigger.
  let again = false;
  let stopped = false;

  const clearTimers = (): void => {
    clearTimeout(writeTimer);
    clearTimeout(retryTimer);
    writeTimer = retryTimer = undefined;
  };

  const go = (): void => {
    if (stopped) return;
    clearTimers();
    if (running) {
      again = true;
      return;
    }
    running = true;
    void engine
      .run()
      .then(
        (s) => s.state,
        () => 'error' as const,
      )
      .then((state) => {
        running = false;
        if (stopped) return;
        if (again) {
          again = false;
          go();
        } else if (state === 'error') {
          retryTimer = setTimeout(go, engine.nextRetryDelay());
        }
      });
  };

  const request = (reason: SyncReason): void => {
    if (stopped) return;
    if (reason !== 'write') return go();
    clearTimeout(writeTimer);
    writeTimer = setTimeout(go, debounceMs);
  };

  const onOnline = (): void => request('online');
  const onVisible = (): void => {
    if (document.visibilityState === 'visible') request('visible');
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisible);

  return {
    request,
    stop() {
      stopped = true;
      clearTimers();
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
