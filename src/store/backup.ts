// Backup files. Version 2 ({ app: "overload", v: 2, at, rows }) holds the user's own table rows;
// the stage 1 file ({ app: "treino-roxo", v: 1, days }) is still accepted and converted.
import type { AnyRow, ExerciseRow, TableName, WorkoutExerciseRow, WorkoutRow } from '../db/rows';
import { isCalendarDate } from '../lib/dates';
import { legacyToRows, parseLegacyBackup, type LegacyContext } from '../legacy/days';

type Tables = Partial<Record<TableName, AnyRow[]>>;

/**
 * Tables a v2 backup holds, and the column naming their owner. Left out:
 * - exercise_translations: always the app catalog;
 * - exercises with owner_id null: the app catalog (only the user's own exercises go in);
 * - profiles: account data (consent, terms) written by the server at sign up. Restoring an old
 *   copy could roll it back, and the store never creates a profile row locally.
 */
const OWNER: [TableName, string][] = [
  ['exercises', 'owner_id'],
  ['workouts', 'user_id'],
  ['workout_exercises', 'user_id'],
  ['sessions', 'user_id'],
  ['set_logs', 'user_id'],
  ['body_weights', 'user_id'],
];

/** A row as written to and read from a file: without the local `_dirty` mark and the server's clock. */
function clean(r: AnyRow): AnyRow {
  const { _dirty: _d, server_updated_at: _s, ...rest } = r as AnyRow & { _dirty?: unknown };
  return rest as AnyRow;
}

/**
 * The backup file of the user's rows. Soft-deleted rows are kept (deleted_at set), so restoring
 * the file on another device keeps the deletions instead of bringing the rows back.
 */
export function buildBackupV2(rows: Tables, now: Date): string {
  const out: Tables = {};
  for (const [table, owner] of OWNER) {
    const list = (rows[table] ?? []).filter((r) => r[owner] != null).map(clean);
    if (list.length) out[table] = list;
  }
  return JSON.stringify({ app: 'overload', v: 2, at: now.toISOString(), rows: out }, null, 1);
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A v2 row the import can take: the user's own, with an id, a valid updated_at and a real date. */
function validRow(raw: unknown, owner: string, userId: string): raw is AnyRow {
  if (!isObject(raw)) return false;
  if (typeof raw.id !== 'string' || !raw.id) return false;
  if (typeof raw.updated_at !== 'string' || Number.isNaN(Date.parse(raw.updated_at))) return false;
  if (raw[owner] !== userId) return false;
  if ('date' in raw && (typeof raw.date !== 'string' || !isCalendarDate(raw.date))) return false;
  return true;
}

/**
 * Reads a backup file into table rows. v2: tables it does not hold are ignored; rows that are
 * not the user's own (other users, app catalog) or are malformed are dropped and counted in
 * `unmapped`. v1: converted with legacyToRows. Throws Error('invalid-backup') for anything else.
 */
export function parseAnyBackup(text: string, ctx: LegacyContext, now: string): { rows: Tables; unmapped: number } {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('invalid-backup');
  }
  if (!isObject(j)) throw new Error('invalid-backup');
  if (j.app === 'treino-roxo') return legacyToRows(parseLegacyBackup(text), ctx, now);
  if (j.app !== 'overload' || j.v !== 2 || !isObject(j.rows)) throw new Error('invalid-backup');

  const rows: Tables = {};
  let unmapped = 0;
  for (const [table, owner] of OWNER) {
    const list = j.rows[table];
    if (!Array.isArray(list)) continue;
    const taken: AnyRow[] = [];
    for (const raw of list) {
      if (validRow(raw, owner, ctx.userId)) taken.push(clean(raw));
      else unmapped++;
    }
    rows[table] = taken;
  }
  return { rows, unmapped };
}

/** The context legacyToRows needs, from the rows in the store (see store/data snapshot()). */
export function legacyContextFrom(rows: Tables, userId: string): LegacyContext {
  const alive = <T>(table: TableName): T[] => (rows[table] ?? []).filter((r) => !r.deleted_at) as unknown as T[];
  const workoutsByCode: Record<string, WorkoutRow> = {};
  // Active workouts win over archived ones with the same template code.
  for (const w of alive<WorkoutRow>('workouts').sort((a, b) => Number(b.archived) - Number(a.archived))) {
    if (w.template_code) workoutsByCode[w.template_code] = w;
  }
  const exercisesBySlug: Record<string, ExerciseRow> = {};
  // The app catalog wins over the user's own exercises with the same slug.
  for (const e of alive<ExerciseRow>('exercises').sort((a, b) => Number(a.owner_id === null) - Number(b.owner_id === null))) {
    if (e.slug) exercisesBySlug[e.slug] = e;
  }
  return { userId, workoutsByCode, workoutExercises: alive<WorkoutExerciseRow>('workout_exercises'), exercisesBySlug };
}
