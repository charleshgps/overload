// In-memory store over the local IndexedDB. Queries are synchronous over memory; every write
// updates memory first, then calls the onChange listeners (synchronously, before the IndexedDB
// write resolves), and returns a promise that resolves once the row is stored as pending.
import type { LocalDb } from '../db/local';
import type {
  AnyRow, BodyWeightRow, ExerciseRow, ExerciseTranslationRow, Locale, ProfileRow, SessionRow, SetLogRow,
  TableName, WorkoutExerciseRow, WorkoutRow,
} from '../db/rows';
import { bodyWeightId, sessionId, setLogId } from '../db/ids';
import { setKg, validReps, validSetNumber, validateRows, weightKg } from '../db/validate';
import type { Exercise, Listed, Mode, Session, SetLog, Workout, WorkoutExercise } from '../domain/types';
import { getLocale } from '../i18n';
import { weekdayOf, type IsoDate } from '../lib/dates';

const TABLES: TableName[] = [
  'profiles', 'exercises', 'exercise_translations', 'workouts', 'workout_exercises', 'sessions', 'set_logs', 'body_weights',
];

type Rows = Record<TableName, Map<string, AnyRow>>;

let db: LocalDb | null = null;
let userId = '';
let rows: Rows = emptyRows();
const listeners = new Set<() => void>();

// Derived indexes, rebuilt from `rows` (catalog ones lazily, log ones on every change).
let catalogStale = true;
let workoutList: Workout[] = [];
let workoutIndex = new Map<string, Workout>();
let exerciseIndex = new Map<string, Exercise>();
let translations = new Map<string, Map<string, string>>(); // exercise id -> locale -> name
let sessionByDate = new Map<IsoDate, SessionRow>();
let setsBySession = new Map<string, SetLogRow[]>();
let weightByDate = new Map<IsoDate, BodyWeightRow>();

function emptyRows(): Rows {
  return Object.fromEntries(TABLES.map((t) => [t, new Map<string, AnyRow>()])) as Rows;
}

const live = (r: { deleted_at?: string | null }): boolean => !r.deleted_at;
const strip = (r: AnyRow): AnyRow => {
  const { _dirty: _, ...rest } = r as AnyRow & { _dirty?: unknown };
  return rest as AnyRow;
};
const nowIso = (): string => new Date().toISOString();
const rowsOf = <T>(table: TableName): T[] => [...rows[table].values()] as unknown as T[];

function rebuildCatalog(): void {
  if (!catalogStale) return;
  exerciseIndex = new Map();
  for (const e of rowsOf<ExerciseRow>('exercises')) {
    if (e.deleted_at) continue;
    exerciseIndex.set(e.id, { id: e.id, slug: e.slug, name: e.name ?? '', unit: e.unit });
  }
  translations = new Map();
  for (const tr of rowsOf<ExerciseTranslationRow>('exercise_translations')) {
    if (tr.deleted_at) continue;
    let m = translations.get(tr.exercise_id);
    if (!m) translations.set(tr.exercise_id, (m = new Map()));
    m.set(tr.locale, tr.name);
  }
  const wes = new Map<string, WorkoutExercise[]>();
  for (const r of rowsOf<WorkoutExerciseRow>('workout_exercises')) {
    if (r.deleted_at) continue;
    const we: WorkoutExercise = {
      id: r.id, exerciseId: r.exercise_id, substituteId: r.substitute_id, sets: r.sets_count,
      repMin: r.rep_min, repMax: r.rep_max, restS: r.rest_s, isCore: r.is_core, position: r.position,
    };
    const list = wes.get(r.workout_id) ?? [];
    list.push(we);
    wes.set(r.workout_id, list);
  }
  workoutIndex = new Map();
  const all: (Workout & { archived: boolean })[] = [];
  for (const r of rowsOf<WorkoutRow>('workouts')) {
    if (r.deleted_at) continue;
    const w: Workout = {
      id: r.id, name: r.name, focus: r.focus, weekday: r.weekday, location: r.location, position: r.position,
      templateCode: r.template_code, exercises: (wes.get(r.id) ?? []).sort((a, b) => a.position - b.position),
    };
    workoutIndex.set(w.id, w);
    all.push({ ...w, archived: r.archived });
  }
  workoutList = all
    .filter((w) => !w.archived)
    .sort((a, b) => a.position - b.position)
    .map((w) => workoutIndex.get(w.id)!);
  catalogStale = false;
}

function rebuildLogs(): void {
  sessionByDate = new Map();
  for (const s of rowsOf<SessionRow>('sessions')) {
    const cur = sessionByDate.get(s.date);
    // Ids are deterministic per day, but prefer a live row if two ever share a date.
    if (!cur || (cur.deleted_at && !s.deleted_at)) sessionByDate.set(s.date, s);
  }
  setsBySession = new Map();
  for (const r of rowsOf<SetLogRow>('set_logs')) {
    if (r.deleted_at) continue;
    const list = setsBySession.get(r.session_id) ?? [];
    list.push(r);
    setsBySession.set(r.session_id, list);
  }
  weightByDate = new Map();
  for (const w of rowsOf<BodyWeightRow>('body_weights')) {
    const cur = weightByDate.get(w.date);
    if (!cur || (cur.deleted_at && !w.deleted_at)) weightByDate.set(w.date, w);
  }
}

function setMemory(table: TableName, list: AnyRow[]): void {
  for (const r of list) rows[table].set(r.id, strip(r));
  if (table === 'sessions' || table === 'set_logs' || table === 'body_weights') rebuildLogs();
  else if (table !== 'profiles') catalogStale = true;
}

function notify(): void {
  for (const fn of [...listeners]) fn();
}

/** Updates memory, notifies listeners, then stores the rows as pending. */
// A reload must not replace memory with IndexedDB rows read before a local write reached the disk.
let writeGen = 0;
let writesInFlight: Promise<void> = Promise.resolve();

async function write(changes: [TableName, AnyRow[]][]): Promise<void> {
  if (!db) throw new Error('store not loaded');
  const target = db;
  writeGen++;
  for (const [table, list] of changes) setMemory(table, list);
  notify();
  const done = (async () => {
    for (const [table, list] of changes) await target.put(table, list);
  })();
  writesInFlight = writesInFlight.then(
    () => done.catch(() => undefined),
    () => done.catch(() => undefined),
  );
  await done;
}

/** Resolves once every local write started so far is stored in IndexedDB. */
export function afterWrites(): Promise<void> {
  return writesInFlight;
}

async function reload(): Promise<void> {
  if (!db) throw new Error('store not loaded');
  for (;;) {
    await writesInFlight;
    const gen = writeGen;
    const next = emptyRows();
    for (const t of TABLES) for (const r of await db.all(t)) next[t].set(r.id, strip(r));
    if (gen !== writeGen) continue; // a write started meanwhile: read again once it is stored
    rows = next;
    catalogStale = true;
    rebuildLogs();
    return;
  }
}

// ---- Loading ----

const PENDING_LOCALE = 'pendingLocale';

/** Applies a locale chosen before the profile row was downloaded, once that row is here. */
async function applyPendingLocale(): Promise<void> {
  if (!db) return;
  const wanted = await db.getMeta<Locale | null>(PENDING_LOCALE);
  if (!wanted) return;
  const cur = rows.profiles.get(userId) as ProfileRow | undefined;
  if (!cur) return;
  if (cur.locale !== wanted) await write([['profiles', [asRow({ ...cur, locale: wanted, updated_at: nowIso() })]]]);
  await db.setMeta(PENDING_LOCALE, null);
}

/**
 * Resets the store to the rows of `localDb` for `uid`, then applies a pending locale if the
 * profile is present (that write notifies onChange). onChange listeners are kept.
 */
export async function loadStore(localDb: LocalDb, uid: string): Promise<void> {
  db = localDb;
  userId = uid;
  await reload();
  await applyPendingLocale();
}

/**
 * Reloads memory from IndexedDB after a download. Does not call onChange (that is for local
 * writes), except through the write of a pending locale once the profile has arrived.
 */
export async function applyRemoteChanges(): Promise<void> {
  await reload();
  await applyPendingLocale();
}

/** A device setting kept with the user's local data (wiped with it). */
export async function getStoreMeta<T>(key: string): Promise<T | undefined> {
  if (!db) throw new Error('store not loaded');
  return db.getMeta<T>(key);
}

export async function setStoreMeta(key: string, value: unknown): Promise<void> {
  if (!db) throw new Error('store not loaded');
  await db.setMeta(key, value);
}

export function onChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---- Queries ----

/** The signed-in user's id, or '' while no store is loaded (no account yet). */
export const currentUserId = (): string => userId;

/** A copy of every row in memory (app catalog included), without local fields, for the backup. */
export function snapshot(): Partial<Record<TableName, AnyRow[]>> {
  return Object.fromEntries(TABLES.map((t) => [t, [...rows[t].values()].map((r) => ({ ...r }))])) as Partial<
    Record<TableName, AnyRow[]>
  >;
}

/** Active workouts (not deleted, not archived), by position. */
export function workouts(): Workout[] {
  rebuildCatalog();
  return workoutList;
}

/** Any non-deleted workout, archived ones included (past sessions may point to them). */
export function workoutById(id: string): Workout | null {
  rebuildCatalog();
  return workoutIndex.get(id) ?? null;
}

/** Any non-deleted exercise (catalog or the user's own). */
export function exerciseById(id: string): Exercise | null {
  rebuildCatalog();
  return exerciseIndex.get(id) ?? null;
}

export function exerciseName(e: Exercise): string {
  if (e.name) return e.name;
  rebuildCatalog();
  const m = translations.get(e.id);
  return m?.get(getLocale()) ?? m?.get('en') ?? e.slug ?? '';
}

function toSession(r: SessionRow): Session {
  const done = r.completed_at ? Date.parse(r.completed_at) : NaN;
  return { id: r.id, date: r.date, workoutId: r.workout_id, mode: r.mode, completedAt: Number.isNaN(done) ? null : done };
}

function liveSessionRow(date: IsoDate): SessionRow | null {
  const r = sessionByDate.get(date);
  return r && live(r) ? r : null;
}

export function sessionOn(date: IsoDate): Session | null {
  const r = liveSessionRow(date);
  return r ? toSession(r) : null;
}

export function workoutFor(date: IsoDate): Workout | null {
  const s = liveSessionRow(date);
  const chosen = s?.workout_id ? workoutById(s.workout_id) : null;
  if (chosen) return chosen;
  const wd = weekdayOf(date);
  return workouts().find((w) => w.weekday === wd) ?? null;
}

export function modeFor(w: Workout, date: IsoDate): Mode {
  if (w.location === 'home') return 'full';
  return liveSessionRow(date)?.mode ?? 'full';
}

export function listExercises(w: Workout, mode: Mode): Listed[] {
  rebuildCatalog();
  const out: Listed[] = [];
  for (const we of w.exercises) {
    if (mode === 'short' && !we.isCore) continue;
    const sub = mode === 'alt' && we.substituteId ? exerciseIndex.get(we.substituteId) : undefined;
    const exercise = sub ?? exerciseIndex.get(we.exerciseId);
    if (!exercise) continue;
    out.push({
      we, exercise, sets: mode === 'short' ? Math.min(we.sets, 3) : we.sets, key: sub ? `${we.id}:alt` : we.id,
    });
  }
  return out;
}

const toSet = (r: SetLogRow): SetLog => ({ kg: r.kg, reps: r.reps, done: r.done });

function indexed(list: SetLogRow[]): (SetLog | undefined)[] {
  const out: (SetLog | undefined)[] = [];
  for (const r of list) out[r.set_number - 1] = toSet(r);
  return out;
}

function setRowsOf(date: IsoDate, l: Listed): SetLogRow[] {
  const s = liveSessionRow(date);
  if (!s) return [];
  return (setsBySession.get(s.id) ?? []).filter((r) => r.workout_exercise_id === l.we.id && r.exercise_id === l.exercise.id);
}

/** Sets of an exercise on a day; index = set_number - 1 (holes are undefined). */
export function setsOf(date: IsoDate, l: Listed): (SetLog | undefined)[] {
  return indexed(setRowsOf(date, l));
}

export function doneCount(date: IsoDate, l: Listed): number {
  return setRowsOf(date, l).filter((r) => r.done).length;
}

/** The latest day before `before` with a done set of the exercise performed, in any workout. */
export function lastSets(exerciseId: string, before: IsoDate): { date: IsoDate; sets: (SetLog | undefined)[] } | null {
  let best: SessionRow | null = null;
  for (const s of sessionByDate.values()) {
    if (!live(s) || s.date >= before || (best && s.date <= best.date)) continue;
    if ((setsBySession.get(s.id) ?? []).some((r) => r.exercise_id === exerciseId && r.done)) best = s;
  }
  if (!best) return null;
  return { date: best.date, sets: indexed((setsBySession.get(best.id) ?? []).filter((r) => r.exercise_id === exerciseId)) };
}

/** The heaviest done set (no load counts as 0) of the exercise on days before `before`; null when none. */
export function bestKgBefore(exerciseId: string, before: IsoDate): number | null {
  let best: number | null = null;
  for (const s of sessionByDate.values()) {
    if (!live(s) || s.date >= before) continue;
    for (const r of setsBySession.get(s.id) ?? []) {
      if (r.exercise_id === exerciseId && r.done) best = Math.max(best ?? 0, r.kg ?? 0);
    }
  }
  return best;
}

/**
 * Done sets per performed exercise (set_logs.exercise_id), one entry per live day with done
 * sets, by date. Map order = first day the exercise was done.
 */
export function doneHistory(): Map<string, { date: IsoDate; sets: SetLog[] }[]> {
  const out = new Map<string, { date: IsoDate; sets: SetLog[] }[]>();
  const days = [...sessionByDate.values()].filter(live).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const s of days) {
    const byEx = new Map<string, SetLogRow[]>();
    for (const r of setsBySession.get(s.id) ?? []) {
      if (!r.done) continue;
      const list = byEx.get(r.exercise_id) ?? [];
      list.push(r);
      byEx.set(r.exercise_id, list);
    }
    for (const [ex, list] of byEx) {
      const entries = out.get(ex) ?? [];
      entries.push({ date: s.date, sets: list.sort((a, b) => a.set_number - b.set_number).map(toSet) });
      out.set(ex, entries);
    }
  }
  return out;
}

export function bodyWeight(date: IsoDate): number | null {
  const r = weightByDate.get(date);
  return r && live(r) ? r.kg : null;
}

export function bodyWeightSeries(): [IsoDate, number][] {
  return [...weightByDate.values()]
    .filter(live)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((r) => [r.date, r.kg]);
}

export function completedDates(): IsoDate[] {
  return [...sessionByDate.values()].filter((s) => live(s) && s.completed_at).map((s) => s.date).sort();
}

// ---- Writes ----

/**
 * The day's session row with `patch` applied. Creates it (deterministic id) when missing, and
 * re-creates a soft-deleted one under the same id with fresh fields and deleted_at cleared.
 */
function sessionRow(date: IsoDate, patch: Partial<SessionRow>): SessionRow {
  const now = nowIso();
  const cur = sessionByDate.get(date);
  if (cur && live(cur)) return { ...cur, ...patch, updated_at: now };
  const w = workoutFor(date);
  return {
    id: sessionId(userId, date), user_id: userId, date, workout_id: w?.id ?? null, mode: 'full', completed_at: null,
    created_at: cur?.created_at ?? now, updated_at: now, deleted_at: null, ...patch,
  };
}

const asRow = (r: object): AnyRow => r as AnyRow;

/** A value the server would refuse (its check constraints); nothing was written. */
export class InvalidValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidValueError';
  }
}

/** Throws InvalidValueError (nothing written) unless 0 < kg <= 1000; stores kg rounded to 2 decimals. */
export async function saveBodyWeight(date: IsoDate, weight: number): Promise<void> {
  const kg = weightKg(weight);
  if (kg === null) throw new InvalidValueError(`body weight out of range: ${weight}`);
  const now = nowIso();
  const cur = weightByDate.get(date);
  const row: BodyWeightRow = {
    id: bodyWeightId(userId, date), user_id: userId, date, kg,
    created_at: cur?.created_at ?? now, updated_at: now, deleted_at: null,
  };
  await write([['body_weights', [asRow(row)]]]);
}

export async function chooseWorkout(date: IsoDate, workoutId: string): Promise<void> {
  await write([['sessions', [asRow(sessionRow(date, { workout_id: workoutId }))]]]);
}

export async function setMode(date: IsoDate, mode: Mode): Promise<void> {
  await write([['sessions', [asRow(sessionRow(date, { mode }))]]]);
}

/**
 * Throws InvalidValueError (nothing written) unless index is an integer 0..19, kg is null or
 * 0..1000 and reps an integer 0..1000. kg is stored rounded to 2 decimals.
 */
export async function logSet(date: IsoDate, l: Listed, index: number, weight: number | null, reps: number): Promise<void> {
  if (!validSetNumber(index + 1)) throw new InvalidValueError(`set index out of range: ${index}`);
  const k = setKg(weight);
  if (!k.ok) throw new InvalidValueError(`kg out of range: ${weight}`);
  if (!validReps(reps)) throw new InvalidValueError(`reps must be an integer 0..1000: ${reps}`);
  const kg = k.v;
  const changes: [TableName, AnyRow[]][] = [];
  let s = liveSessionRow(date);
  if (!s) {
    const w = workoutFor(date);
    s = sessionRow(date, { mode: w ? modeFor(w, date) : 'full' });
    changes.push(['sessions', [asRow(s)]]);
  }
  const id = setLogId(s.id, l.we.id, l.exercise.id, index + 1);
  const now = nowIso();
  const cur = rows.set_logs.get(id) as SetLogRow | undefined;
  const row: SetLogRow = {
    id, user_id: userId, session_id: s.id, workout_exercise_id: l.we.id, exercise_id: l.exercise.id,
    set_number: index + 1, kg, reps, done: true, created_at: cur?.created_at ?? now, updated_at: now, deleted_at: null,
  };
  changes.push(['set_logs', [asRow(row)]]);
  await write(changes);
}

/** Marks a set not done (keeps kg and reps). No write when the set was never logged. */
export async function unmarkSet(date: IsoDate, l: Listed, index: number): Promise<void> {
  const s = liveSessionRow(date);
  if (!s) return;
  const cur = rows.set_logs.get(setLogId(s.id, l.we.id, l.exercise.id, index + 1)) as SetLogRow | undefined;
  if (!cur || cur.deleted_at) return;
  await write([['set_logs', [asRow({ ...cur, done: false, updated_at: nowIso() })]]]);
}

export async function finishSession(date: IsoDate): Promise<void> {
  await write([['sessions', [asRow(sessionRow(date, { completed_at: nowIso() }))]]]);
}

export async function reopenSession(date: IsoDate): Promise<void> {
  await write([['sessions', [asRow(sessionRow(date, { completed_at: null }))]]]);
}

/**
 * Writes the profile's locale, changing only locale and updated_at. Never creates a profile row:
 * the push is a whole-row upsert and would erase the server's consent record. With no profile
 * yet, the locale is kept in meta (`pendingLocale`) and written when the profile arrives
 * (loadStore / applyRemoteChanges); that case does not call onChange.
 */
export async function setProfileLocale(locale: Locale): Promise<void> {
  if (!db) throw new Error('store not loaded');
  const cur = rows.profiles.get(userId) as ProfileRow | undefined;
  if (!cur) {
    await db.setMeta(PENDING_LOCALE, locale);
    return;
  }
  await db.setMeta(PENDING_LOCALE, null);
  await write([['profiles', [asRow({ ...cur, locale, updated_at: nowIso() })]]]);
}

/**
 * Imports rows (e.g. from a backup): a row replaces the stored one only when it is newer, as
 * applyRemote does, but is stored as pending so it gets pushed. Returns how many rows were taken.
 * Rows the server would refuse (db/validate: its checks, foreign keys, deterministic ids, a clock
 * more than a day ahead, another owner, profiles and catalog tables) are dropped, not counted,
 * and reported one by one to `onInvalid`; kg of the rows kept is rounded to 2 decimals.
 */
export async function importRows(
  input: Partial<Record<TableName, AnyRow[]>>,
  onInvalid?: (table: TableName, row: AnyRow) => void,
): Promise<number> {
  const valid = validateRows(
    input,
    { userId, now: nowIso(), lookup: (t, id) => rows[t].get(id) },
    (table, row) => onInvalid?.(table, row as AnyRow),
  );
  const changes: [TableName, AnyRow[]][] = [];
  let count = 0;
  for (const table of TABLES) {
    const taken = (valid[table] ?? []).filter((r) => {
      const cur = rows[table].get(r.id);
      if (!cur) return true;
      const a = Date.parse(r.updated_at);
      const b = Date.parse(cur.updated_at);
      return !Number.isNaN(a) && (Number.isNaN(b) || a > b);
    });
    if (taken.length) changes.push([table, taken]);
    count += taken.length;
  }
  if (count) await write(changes);
  return count;
}
