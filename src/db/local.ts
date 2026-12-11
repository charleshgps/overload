import { openDB, type IDBPDatabase } from 'idb';
import type { AnyRow, TableName } from './rows';

export type LocalRow = AnyRow & { _dirty: 0 | 1 };

export interface LocalDb {
  all(table: TableName): Promise<LocalRow[]>;
  /** Stores rows as pending (_dirty 1). */
  put(table: TableName, rows: AnyRow[]): Promise<void>;
  dirty(table: TableName): Promise<LocalRow[]>;
  /** Clears the pending flag only where the stored updated_at is still the pushed one. */
  markClean(table: TableName, rows: AnyRow[]): Promise<void>;
  /**
   * Merges server rows in one transaction; returns how many rows arrived in a version the device
   * did not have (new row or other updated_at). A re-read or the echo of its own push counts 0.
   */
  applyRemote(table: TableName, rows: AnyRow[]): Promise<number>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  pendingCount(): Promise<number>;
  /** Wipes every table and meta (sign out and delete data). */
  clear(): Promise<void>;
}

const TABLES: TableName[] = [
  'profiles',
  'exercises',
  'exercise_translations',
  'workouts',
  'workout_exercises',
  'sessions',
  'set_logs',
  'body_weights',
];

// Timestamps are compared by instant (Date.parse), never as text: the server may return
// '+00:00' or microsecond forms while local ones are 'Z' from toISOString().
function sameInstant(a: string, b: string): boolean {
  const x = Date.parse(a);
  const y = Date.parse(b);
  return Number.isNaN(x) || Number.isNaN(y) ? a === b : x === y;
}

function isAfter(a: string, b: string): boolean {
  const x = Date.parse(a);
  const y = Date.parse(b);
  return !Number.isNaN(x) && !Number.isNaN(y) && x > y;
}

export async function openLocalDb(name = 'overload'): Promise<LocalDb> {
  const db: IDBPDatabase = await openDB(name, 1, {
    upgrade(d) {
      for (const t of TABLES) {
        const store = d.createObjectStore(t, { keyPath: 'id' });
        store.createIndex('dirty', '_dirty');
      }
      d.createObjectStore('meta');
    },
  });

  return {
    async all(table) {
      return (await db.getAll(table)) as LocalRow[];
    },

    async put(table, rows) {
      const tx = db.transaction(table, 'readwrite');
      for (const r of rows) await tx.store.put({ ...r, _dirty: 1 });
      await tx.done;
    },

    async dirty(table) {
      return (await db.getAllFromIndex(table, 'dirty', 1)) as LocalRow[];
    },

    async markClean(table, rows) {
      const tx = db.transaction(table, 'readwrite');
      for (const r of rows) {
        const stored = (await tx.store.get(r.id)) as LocalRow | undefined;
        if (stored && stored._dirty === 1 && sameInstant(stored.updated_at, r.updated_at)) {
          await tx.store.put({ ...stored, _dirty: 0 });
        }
      }
      await tx.done;
    },

    async applyRemote(table, rows) {
      const tx = db.transaction(table, 'readwrite');
      let changed = 0;
      for (const r of rows) {
        const local = (await tx.store.get(r.id)) as LocalRow | undefined;
        if (local && local._dirty === 1 && isAfter(local.updated_at, r.updated_at)) continue;
        await tx.store.put({ ...r, _dirty: 0 });
        if (!local || !sameInstant(local.updated_at, r.updated_at)) changed++;
      }
      await tx.done;
      return changed;
    },

    async getMeta<T>(key: string) {
      return (await db.get('meta', key)) as T | undefined;
    },

    async setMeta(key, value) {
      await db.put('meta', value, key);
    },

    async pendingCount() {
      let n = 0;
      for (const t of TABLES) n += await db.countFromIndex(t, 'dirty', 1);
      return n;
    },

    async clear() {
      const tx = db.transaction([...TABLES, 'meta'], 'readwrite');
      for (const t of [...TABLES, 'meta']) await tx.objectStore(t).clear();
      await tx.done;
    },
  };
}
