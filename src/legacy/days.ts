// The stage 1 storage format ("treino-roxo"): one record per day, kept in localStorage and in
// backup files. Read here to keep old backups importable and to convert them into table rows.

import type { Mode, WorkoutId } from '../domain/types';
import { WEEKDAY_WORKOUT, WORKOUTS, normalizeMode } from '../domain/workouts';
import { bodyWeightId, sessionId, setLogId } from '../db/ids';
import type {
  AnyRow, BodyWeightRow, ExerciseRow, SessionRow, SetLogRow, TableName, WorkoutExerciseRow, WorkoutRow,
} from '../db/rows';
import { parseNum } from '../lib/numbers';
import { isCalendarDate, isIsoDate, weekdayOf, type IsoDate } from '../lib/dates';

export const STORAGE_KEY = 'treino-roxo';

export interface LegacySetLog { kg: number | null; r: number | null; ok: boolean }
export interface LegacyDayRecord {
  peso?: number | null;                 // morning body weight in kg
  wid?: WorkoutId;                      // workout chosen for the day (overrides the weekday plan)
  mode?: Mode;
  sets?: Record<string, LegacySetLog[]>; // key: exercise key ("sup" or "sup_a")
  fin?: number;                         // epoch ms when the workout was finished
}
export type LegacyDays = Record<IsoDate, LegacyDayRecord>;

const toSet = (raw: unknown): LegacySetLog => {
  const z = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { kg: parseNum(z.kg), r: parseNum(z.r), ok: z.ok === true };
};

/** Copies a stored or imported day keeping only known fields with the right types (files may be edited by hand). */
export function normalizeDay(raw: unknown): LegacyDayRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const d: LegacyDayRecord = {};
  if ('peso' in r) d.peso = parseNum(r.peso);
  if (typeof r.wid === 'string' && Object.hasOwn(WORKOUTS, r.wid)) d.wid = r.wid as WorkoutId;
  if ('mode' in r) d.mode = normalizeMode(r.mode);
  if (r.sets && typeof r.sets === 'object' && !Array.isArray(r.sets)) {
    const sets: Record<string, LegacySetLog[]> = {};
    for (const [k, v] of Object.entries(r.sets as Record<string, unknown>)) {
      if (Array.isArray(v)) sets[k] = v.map(toSet);
    }
    d.sets = sets;
  }
  if (typeof r.fin === 'number' && Number.isFinite(r.fin)) d.fin = r.fin;
  return d;
}

/** Normalizes every day of a raw `days` object, dropping keys that are not ISO dates. */
export function normalizeAll(raw: unknown): LegacyDays {
  const out: LegacyDays = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isIsoDate(k)) continue;
    const day = normalizeDay(v);
    if (day) out[k] = day;
  }
  return out;
}

/** Days kept by stage 1 in localStorage, or null when there are none or they cannot be read. */
export function readLegacyStorage(): LegacyDays | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const j = JSON.parse(raw) as { days?: unknown } | null;
    if (!j || typeof j !== 'object' || !j.days || typeof j.days !== 'object') return null;
    return normalizeAll(j.days);
  } catch {
    return null;
  }
}

/** Reads a stage 1 backup file. Throws Error('invalid-backup') for anything else. */
export function parseLegacyBackup(text: string): LegacyDays {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('invalid-backup');
  }
  const o = j as { app?: unknown; days?: unknown } | null;
  if (!o || o.app !== 'treino-roxo' || typeof o.days !== 'object' || o.days === null) {
    throw new Error('invalid-backup');
  }
  return normalizeAll(o.days);
}

export interface LegacyContext {
  userId: string;
  workoutsByCode: Record<string, WorkoutRow>;
  workoutExercises: WorkoutExerciseRow[];
  exercisesBySlug: Record<string, ExerciseRow>;
}

const MAX_SETS = 20; // set_logs.set_number between 1 and 20

/** A number the column accepts (0..max, `decimals` places), or null. */
function inRange(v: number | null | undefined, max: number, decimals: number): number | null {
  if (v == null || !Number.isFinite(v) || v < 0 || v > max) return null;
  const f = 10 ** decimals;
  return Math.round(v * f) / f;
}

const MAX_FIN = Date.UTC(9999, 11, 31, 23, 59, 59, 999);

/**
 * completed_at for a legacy `fin` (epoch ms), or null. A time before 1970 or after year 9999
 * cannot come from the old app; such a value would make toISOString() throw (beyond what Date
 * holds) or give a year Postgres refuses, failing the whole push. The day is then imported as
 * not finished: its sets are kept and the user can finish it again.
 */
function finishedAt(fin: number | undefined): string | null {
  if (typeof fin !== 'number' || !Number.isFinite(fin) || fin < 0 || fin > MAX_FIN) return null;
  return new Date(fin).toISOString();
}

const isEmptySet = (s: LegacySetLog | null | undefined): boolean =>
  !s || (s.kg == null && s.r == null && s.ok !== true);

/**
 * Converts stage 1 days into table rows. Every id is deterministic, so converting the same
 * days on two devices yields the same rows and they converge on the server.
 * Sets whose workout or exercise cannot be found are counted in `unmapped` and dropped.
 */
export function legacyToRows(
  days: LegacyDays,
  ctx: LegacyContext,
  now: string,
): { rows: Partial<Record<TableName, AnyRow[]>>; unmapped: number } {
  const { userId } = ctx;
  const stamps = { created_at: now, updated_at: now, deleted_at: null };
  const bodyWeights: BodyWeightRow[] = [];
  const sessions: SessionRow[] = [];
  const setLogs: SetLogRow[] = [];
  let unmapped = 0;

  for (const date of Object.keys(days).sort()) {
    const day = days[date];
    if (!day) continue;
    // Postgres rejects an impossible date (2026-02-31) and would fail the whole push batch:
    // drop the day and report its weight and each non-empty set as unmapped.
    if (!isCalendarDate(date)) {
      if (day.peso != null) unmapped++;
      for (const list of Object.values(day.sets ?? {})) {
        if (Array.isArray(list)) unmapped += list.filter((s) => !isEmptySet(s)).length;
      }
      continue;
    }

    if (day.peso != null) {
      const kg = inRange(day.peso, 1000, 2);
      if (kg != null && kg > 0) {
        bodyWeights.push({ id: bodyWeightId(userId, date), user_id: userId, date, kg, ...stamps });
      } else {
        unmapped++; // body_weights.kg must be > 0 and <= 1000
      }
    }

    if (day.wid === undefined && day.mode === undefined && day.sets === undefined && day.fin === undefined) continue;

    const code = day.wid ?? WEEKDAY_WORKOUT[weekdayOf(date)];
    const workout = code !== undefined && Object.hasOwn(ctx.workoutsByCode, code) ? ctx.workoutsByCode[code] : undefined;
    const sid = sessionId(userId, date);
    const fin = finishedAt(day.fin);
    sessions.push({
      id: sid,
      user_id: userId,
      date,
      workout_id: workout?.id ?? null,
      mode: normalizeMode(day.mode),
      completed_at: fin,
      ...stamps,
    });

    const wes = workout ? ctx.workoutExercises.filter((we) => we.workout_id === workout.id && !we.deleted_at) : [];
    for (const [key, list] of Object.entries(day.sets ?? {})) {
      if (!Array.isArray(list)) continue;
      const exercise = Object.hasOwn(ctx.exercisesBySlug, key) ? ctx.exercisesBySlug[key] : undefined;
      // "sup" is the planned exercise; "sup_a" is logged against the slot whose substitute it is.
      const we = exercise
        ? wes.find((w) => w.exercise_id === exercise.id) ?? wes.find((w) => w.substitute_id === exercise.id)
        : undefined;
      list.forEach((s, i) => {
        if (isEmptySet(s)) return;
        if (!exercise || !we || i >= MAX_SETS) {
          unmapped++;
          return;
        }
        const setNumber = i + 1;
        setLogs.push({
          id: setLogId(sid, we.id, exercise.id, setNumber),
          user_id: userId,
          session_id: sid,
          workout_exercise_id: we.id,
          exercise_id: exercise.id,
          set_number: setNumber,
          kg: inRange(s.kg, 1000, 2),
          reps: inRange(s.r, 1000, 0),
          done: s.ok === true,
          ...stamps,
        });
      });
    }
  }

  const asRows = (r: object[]): AnyRow[] => r as unknown as AnyRow[];
  return {
    rows: { body_weights: asRows(bodyWeights), sessions: asRows(sessions), set_logs: asRows(setLogs) },
    unmapped,
  };
}
