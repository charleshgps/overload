// Sync engine: pushes pending local rows, then pulls server changes by (server_updated_at, id).
// Conflicts are settled by updated_at on both sides (server keep_newest, LocalDb.applyRemote).
// Generic over tables: imports nothing from features/, store/ or domain/.
import type { LocalDb, LocalRow } from '../db/local';
import type { AnyRow, TableName } from '../db/rows';

export interface Cursor {
  at: string;
  id: string;
}

/** Order = push order (parents before children). */
export interface TableSpec {
  name: TableName;
  push: boolean;
}

export const TABLES: TableSpec[] = [
  { name: 'profiles', push: true },
  { name: 'exercises', push: true },
  { name: 'exercise_translations', push: false },
  { name: 'workouts', push: true },
  { name: 'workout_exercises', push: true },
  { name: 'sessions', push: true },
  { name: 'set_logs', push: true },
  { name: 'body_weights', push: true },
];

export interface Remote {
  /** Upsert; throws on failure (AuthError on 401 or no session). */
  push(table: TableName, rows: AnyRow[]): Promise<void>;
  /** Rows after the cursor, ascending by (server_updated_at, id). */
  pull(table: TableName, after: Cursor | null, limit: number): Promise<AnyRow[]>;
}

export class AuthError extends Error {}

export type SyncState = 'synced' | 'pending' | 'offline' | 'error' | 'auth';

export interface SyncStatus {
  state: SyncState;
  pending: number;
}

/**
 * The server stamps server_updated_at at write time, not commit time, so a transaction that
 * commits late can carry a stamp older than rows already pulled. The first pull page of every
 * run re-reads this window before the stored cursor; applyRemote is idempotent.
 */
export const PULL_OVERLAP_MS = 30_000;

const PAGE_SIZE = 500;
const BATCH_SIZE = 200;
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 300_000;

const cursorKey = (table: TableName) => `cursor:${table}`;

/** Drops the local pending flag and the server-owned stamp before sending. */
function toWire(row: LocalRow): AnyRow {
  const { _dirty: _flag, server_updated_at: _stamp, ...rest } = row;
  return rest as AnyRow;
}

function overlapStart(cursor: Cursor): Cursor {
  const t = Date.parse(cursor.at);
  // An unparseable stamp is used as is: the exact cursor is still correct, just without overlap.
  if (Number.isNaN(t)) return cursor;
  return { at: new Date(t - PULL_OVERLAP_MS).toISOString(), id: '' };
}

function defaultIsOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export class SyncEngine {
  private readonly pageSize: number;
  private readonly batchSize: number;
  private readonly isOnline: () => boolean;
  private current: SyncStatus = { state: 'synced', pending: 0 };
  private readonly listeners = new Set<(s: SyncStatus) => void>();
  private inFlight: Promise<SyncStatus> | null = null;
  private failures = 0;
  private changedRows = 0;

  constructor(
    private readonly local: LocalDb,
    private readonly remote: Remote,
    opts: { pageSize?: number; batchSize?: number; isOnline?: () => boolean } = {},
  ) {
    this.pageSize = opts.pageSize ?? PAGE_SIZE;
    this.batchSize = opts.batchSize ?? BATCH_SIZE;
    this.isOnline = opts.isOnline ?? defaultIsOnline;
  }

  /** Pushes every pending row, then pulls until drained. A call during a run joins that run. */
  run(): Promise<SyncStatus> {
    if (!this.inFlight) {
      this.inFlight = this.runOnce().finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  /** Stored rows the last pull changed: the in-memory store needs a reload only when this is above 0. */
  changed(): number {
    return this.changedRows;
  }

  status(): SyncStatus {
    return { ...this.current };
  }

  subscribe(fn: (s: SyncStatus) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  /**
   * Recounts pending rows after a local write. 'synced' becomes 'pending' at once, so the badge
   * never claims a change was sent while it waits for the debounce; other states keep their
   * meaning and only update the count. Does nothing while a run is in flight (it reports itself).
   */
  async refreshPending(): Promise<SyncStatus> {
    if (this.inFlight) return this.status();
    let pending: number;
    try {
      pending = await this.local.pendingCount();
    } catch {
      return this.status();
    }
    const { state } = this.current;
    const next: SyncState = state === 'synced' || state === 'pending' ? (pending > 0 ? 'pending' : 'synced') : state;
    if (next === state && pending === this.current.pending) return this.status();
    this.current = { state: next, pending };
    for (const fn of [...this.listeners]) fn(this.status());
    return this.status();
  }

  /** Wait before retrying after an error: 2 s, 4 s, 8 s ... up to 300 s; 2 s after a success. */
  nextRetryDelay(): number {
    if (this.failures <= 1) return FIRST_RETRY_MS;
    return Math.min(FIRST_RETRY_MS * 2 ** (this.failures - 1), MAX_RETRY_MS);
  }

  private async runOnce(): Promise<SyncStatus> {
    this.changedRows = 0;
    if (!this.isOnline()) return this.finish('offline');
    try {
      for (const t of TABLES) if (t.push) await this.pushTable(t.name);
      for (const t of TABLES) await this.pullTable(t.name);
    } catch (e) {
      if (e instanceof AuthError) return this.finish('auth');
      this.failures = Math.min(this.failures + 1, 32);
      return this.finish('error');
    }
    this.failures = 0;
    return this.finish('ok');
  }

  private async finish(outcome: 'ok' | 'offline' | 'auth' | 'error'): Promise<SyncStatus> {
    let pending = this.current.pending;
    try {
      pending = await this.local.pendingCount();
    } catch {
      // Keep the last known count; the state below still reports what happened.
    }
    const state: SyncState = outcome === 'ok' ? (pending > 0 ? 'pending' : 'synced') : outcome;
    this.current = { state, pending };
    for (const fn of [...this.listeners]) fn(this.status());
    return this.status();
  }

  private async pushTable(table: TableName): Promise<void> {
    const rows = (await this.local.dirty(table)).map(toWire);
    for (let i = 0; i < rows.length; i += this.batchSize) {
      const batch = rows.slice(i, i + this.batchSize);
      await this.remote.push(table, batch);
      await this.local.markClean(table, batch);
    }
  }

  private async pullTable(table: TableName): Promise<void> {
    const stored = await this.local.getMeta<Cursor>(cursorKey(table));
    let after: Cursor | null = stored ? overlapStart(stored) : null;
    for (;;) {
      const page = await this.remote.pull(table, after, this.pageSize);
      if (page.length === 0) return;
      this.changedRows += await this.local.applyRemote(table, page);
      const last = page[page.length - 1];
      if (typeof last.server_updated_at !== 'string') throw new Error(`${table}: pulled row without server_updated_at`);
      after = { at: last.server_updated_at, id: last.id };
      await this.local.setMeta(cursorKey(table), after);
      if (page.length < this.pageSize) return;
    }
  }
}
