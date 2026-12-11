// In-memory server with the database's sync rules (supabase/migrations/0001_core.sql):
// every write stamps server_updated_at from an increasing clock, an update carrying an older
// updated_at is dropped, and pulls page by (server_updated_at, id) ascending.
import type { AnyRow, TableName } from '../../src/db/rows';
import { AuthError, type Cursor, type Remote } from '../../src/sync/engine';

export interface Call {
  op: 'push' | 'pull';
  table: TableName;
  rows: AnyRow[];
  after: Cursor | null;
}

function compareKey(a: { at: string; id: string }, b: { at: string; id: string }): number {
  const d = Date.parse(a.at) - Date.parse(b.at);
  if (d !== 0) return d;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export class FakeRemote implements Remote {
  readonly tables = new Map<TableName, Map<string, AnyRow>>();
  readonly calls: Call[] = [];
  private clock = Date.parse('2026-12-10T00:00:00.000Z');
  private failures = 0;
  private authFailing = false;

  /** Makes the next n calls (push or pull) throw a plain error. */
  failNext(n: number): void {
    this.failures = n;
  }

  /** While on, every call throws AuthError (401 or no session). */
  failAuth(on = true): void {
    this.authFailing = on;
  }

  /** Server clock: strictly increasing, 1 ms per write. */
  now(): string {
    this.clock += 1;
    return new Date(this.clock).toISOString();
  }

  table(name: TableName): Map<string, AnyRow> {
    let t = this.tables.get(name);
    if (!t) {
      t = new Map();
      this.tables.set(name, t);
    }
    return t;
  }

  rows(name: TableName): AnyRow[] {
    return [...this.table(name).values()];
  }

  /** Server-side write as another client would do it (goes through the same rules). */
  write(name: TableName, rows: AnyRow[]): void {
    const t = this.table(name);
    for (const r of rows) {
      const old = t.get(r.id);
      if (old && Date.parse(r.updated_at) < Date.parse(old.updated_at)) continue; // keep_newest
      t.set(r.id, { ...r, server_updated_at: this.now() });
    }
  }

  /** Stores a row with the given server_updated_at as-is (a transaction that committed late). */
  insertRaw(name: TableName, row: AnyRow & { server_updated_at: string }): void {
    this.table(name).set(row.id, { ...row });
  }

  private gate(): void {
    if (this.authFailing) throw new AuthError('not signed in');
    if (this.failures > 0) {
      this.failures--;
      throw new Error('network down');
    }
  }

  async push(table: TableName, rows: AnyRow[]): Promise<void> {
    this.calls.push({ op: 'push', table, rows: rows.map((r) => ({ ...r })), after: null });
    this.gate();
    this.write(table, rows);
  }

  async pull(table: TableName, after: Cursor | null, limit: number): Promise<AnyRow[]> {
    this.calls.push({ op: 'pull', table, rows: [], after: after ? { ...after } : null });
    this.gate();
    return this.rows(table)
      .map((r) => ({ r, k: { at: r.server_updated_at as string, id: r.id } }))
      .filter(({ k }) => !after || compareKey(k, after) > 0)
      .sort((a, b) => compareKey(a.k, b.k))
      .slice(0, limit)
      .map(({ r }) => ({ ...r }));
  }
}
