// The rules the server applies to a pushed row (supabase/migrations/0001_core.sql: check
// constraints, foreign keys, unique keys, the future-clock trigger), checked before a row is
// imported. A row the server refuses would stay pending forever and block its push batch.
// Used by importRows (every rule) and by parseAnyBackup (the per-row ones).
import type { AnyRow, TableName } from './rows';
import { bodyWeightId, sessionId, setLogId } from './ids';
import { isCalendarDate } from '../lib/dates';

type Tables = Partial<Record<TableName, AnyRow[]>>;

/** Tables a user may import into, parents first: a refused parent then also refuses its children. */
export const IMPORT_TABLES: TableName[] = [
  'exercises', 'workouts', 'workout_exercises', 'sessions', 'set_logs', 'body_weights',
];

/** The column naming a row's owner. */
export const OWNER_COLUMN: Partial<Record<TableName, string>> = {
  exercises: 'owner_id', workouts: 'user_id', workout_exercises: 'user_id', sessions: 'user_id', set_logs: 'user_id',
  body_weights: 'user_id',
};

export interface RowContext {
  userId: string;
  /** The current time (ISO): updated_at may not be more than one day after it. */
  now: string;
}

const DAY_MS = 86_400_000;
const MIN_TS = Date.UTC(1, 0, 1);
const MAX_TS = Date.UTC(9999, 11, 31, 23, 59, 59, 999);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const INT32 = 2_147_483_647;
function isTs(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  const t = Date.parse(v);
  return !Number.isNaN(t) && t >= MIN_TS && t <= MAX_TS;
}
const isTsOrNull = (v: unknown): boolean => v === null || v === undefined || isTs(v);
/** char_length in Postgres counts code points. */
const len = (s: string): number => [...s].length;
const textOrNull = (v: unknown, max: number): boolean => v === null || v === undefined || (typeof v === 'string' && len(v) <= max);
const oneOf = (v: unknown, list: readonly unknown[]): boolean => list.includes(v);

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** set_logs.kg: null or 0..1000, rounded to 2 decimals (numeric(6,2)). */
export function setKg(kg: unknown): { ok: true; v: number | null } | { ok: false } {
  if (kg === null || kg === undefined) return { ok: true, v: null };
  if (typeof kg !== 'number' || !Number.isFinite(kg)) return { ok: false };
  const v = round2(kg);
  return v >= 0 && v <= 1000 ? { ok: true, v } : { ok: false };
}
/** set_logs.reps: an integer 0..1000. */
export const validReps = (reps: unknown): reps is number => isInt(reps, 0, 1000);
/** set_logs.set_number: an integer 1..20. */
export const validSetNumber = (n: unknown): n is number => isInt(n, 1, 20);
/** body_weights.kg: more than 0 and at most 1000, rounded to 2 decimals; null when invalid. */
export function weightKg(kg: unknown): number | null {
  if (typeof kg !== 'number' || !Number.isFinite(kg)) return null;
  const v = round2(kg);
  return v > 0 && v <= 1000 ? v : null;
}

/** Copy without the local `_dirty` mark and the server's clock (the server sets it). */
export function withoutLocalFields(r: AnyRow): AnyRow {
  const { _dirty: _d, server_updated_at: _s, ...rest } = r as AnyRow & { _dirty?: unknown };
  return rest as AnyRow;
}

/** The table's own checks. Returns the row to store (kg rounded) or null. */
function checkColumns(table: TableName, r: Record<string, unknown>): Record<string, unknown> | null {
  switch (table) {
    case 'exercises':
      return textOrNull(r.slug, Infinity) && textOrNull(r.name, 80) && textOrNull(r.muscle_group, 40) && oneOf(r.unit, ['kg', 's'])
        ? r : null;
    case 'workouts':
      return typeof r.name === 'string' && len(r.name) >= 1 && len(r.name) <= 60 && textOrNull(r.focus, 120)
        && (r.weekday === null || r.weekday === undefined || isInt(r.weekday, 0, 6))
        && oneOf(r.location, ['gym', 'home']) && isInt(r.position, -INT32 - 1, INT32) && typeof r.archived === 'boolean'
        && (r.template_code === null || r.template_code === undefined || oneOf(r.template_code, ['A', 'B', 'C', 'H1', 'H2']))
        ? r : null;
    case 'workout_exercises':
      return isUuid(r.workout_id) && isUuid(r.exercise_id) && (r.substitute_id === null || r.substitute_id === undefined || isUuid(r.substitute_id))
        && isInt(r.sets_count, 1, 20) && isInt(r.rep_min, 0, 1000) && isInt(r.rep_max, 0, 1000)
        && (r.rep_min as number) <= (r.rep_max as number) && isInt(r.rest_s, 0, 3600)
        && typeof r.is_core === 'boolean' && isInt(r.position, -INT32 - 1, INT32)
        ? r : null;
    case 'sessions':
      return isCalendarDate(r.date) && r.id === sessionId(r.user_id as string, r.date)
        && (r.workout_id === null || r.workout_id === undefined || isUuid(r.workout_id))
        && oneOf(r.mode, ['full', 'short', 'alt']) && isTsOrNull(r.completed_at)
        ? r : null;
    case 'set_logs': {
      const kg = setKg(r.kg);
      if (!kg.ok || !validSetNumber(r.set_number) || (r.reps !== null && r.reps !== undefined && !validReps(r.reps))) return null;
      if (typeof r.done !== 'boolean' || !isUuid(r.session_id) || !isUuid(r.workout_exercise_id) || !isUuid(r.exercise_id)) return null;
      if (r.id !== setLogId(r.session_id, r.workout_exercise_id, r.exercise_id, r.set_number)) return null;
      return { ...r, kg: kg.v };
    }
    case 'body_weights': {
      const kg = weightKg(r.kg);
      if (kg === null || !isCalendarDate(r.date) || r.id !== bodyWeightId(r.user_id as string, r.date)) return null;
      return { ...r, kg };
    }
    default:
      return null; // profiles and exercise_translations are never imported
  }
}

/**
 * The checks one row passes on its own: an importable table, the user as owner, uuid id, sync
 * timestamps (updated_at at most one day ahead of `now`), the column checks and the
 * deterministic ids of sessions, body weights and sets. Returns the row to store, or null.
 */
export function checkRow(table: TableName, raw: unknown, ctx: RowContext): AnyRow | null {
  const owner = OWNER_COLUMN[table];
  if (!owner || !isObject(raw)) return null;
  const r = withoutLocalFields(raw as AnyRow) as Record<string, unknown>;
  if (!isUuid(r.id) || r[owner] !== ctx.userId) return null;
  if (!isTs(r.updated_at) || Date.parse(r.updated_at) > Date.parse(ctx.now) + DAY_MS) return null;
  if (!isTs(r.created_at) || !isTsOrNull(r.deleted_at)) return null;
  const out = checkColumns(table, r);
  return out ? (out as AnyRow) : null;
}

/** A row already stored locally, by table and id (rows of the app catalog included). */
export type Lookup = (table: TableName, id: string) => AnyRow | undefined;

/** The foreign keys of a row: [referenced table, id]; ids that may be null are left out when null. */
function refsOf(table: TableName, r: AnyRow): [TableName, string][] {
  const out: [TableName, string][] = [];
  const add = (t: TableName, id: unknown): void => {
    if (typeof id === 'string') out.push([t, id]);
  };
  if (table === 'workout_exercises') {
    add('workouts', r.workout_id);
    add('exercises', r.exercise_id);
    add('exercises', r.substitute_id);
  } else if (table === 'sessions') {
    add('workouts', r.workout_id);
  } else if (table === 'set_logs') {
    add('sessions', r.session_id);
    add('workout_exercises', r.workout_exercise_id);
    add('exercises', r.exercise_id);
  }
  return out;
}

/**
 * Every rule: checkRow, then the references (foreign keys and same-owner triggers). A reference
 * must point to a row accepted earlier in this batch or already stored; an exercise must be the
 * app catalog's or the user's own. Tables are checked parents first, so a refused parent also
 * refuses its children. Rows refused are reported to `onInvalid`.
 */
export function validateRows(
  input: Partial<Record<TableName, unknown[]>>,
  ctx: RowContext & { lookup: Lookup },
  onInvalid?: (table: TableName, row: unknown) => void,
): Tables {
  const accepted = new Map<TableName, Map<string, AnyRow>>();
  const find = (t: TableName, id: string): AnyRow | undefined => accepted.get(t)?.get(id) ?? ctx.lookup(t, id);
  const refOk = (t: TableName, id: string): boolean => {
    const row = find(t, id);
    if (!row) return false;
    const owner = t === 'exercises' ? row.owner_id : row.user_id;
    return t === 'exercises' ? owner === null || owner === undefined || owner === ctx.userId : owner === ctx.userId;
  };
  const out: Tables = {};
  for (const table of Object.keys(input) as TableName[]) {
    if (!IMPORT_TABLES.includes(table)) for (const raw of input[table] ?? []) onInvalid?.(table, raw);
  }
  for (const table of IMPORT_TABLES) {
    const list = input[table];
    if (!list) continue;
    const mine = new Map<string, AnyRow>();
    accepted.set(table, mine);
    const kept: AnyRow[] = [];
    for (const raw of list) {
      const r = checkRow(table, raw, ctx);
      if (r && refsOf(table, r).every(([t, id]) => refOk(t, id))) {
        kept.push(r);
        mine.set(r.id, r);
      } else onInvalid?.(table, raw);
    }
    out[table] = kept;
  }
  return out;
}
