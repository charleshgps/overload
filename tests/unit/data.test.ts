import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import starter from '../fixtures/starter.json';
import { openLocalDb, type LocalDb } from '../../src/db/local';
import type { AnyRow, TableName } from '../../src/db/rows';
import { bodyWeightId, catalogExerciseId, sessionId, setLogId } from '../../src/db/ids';
import { setLocale } from '../../src/i18n';
import {
  bodyWeight, bodyWeightSeries, chooseWorkout, completedDates, doneCount, exerciseName, finishSession,
  lastSets, listExercises, loadStore, logSet, onChange, reopenSession, saveBodyWeight, sessionOn, setMode,
  setsOf, unmarkSet, workoutById, workoutFor, workouts, modeFor, importRows, applyRemoteChanges,
  setProfileLocale, InvalidValueError, bestKgBefore,
} from '../../src/store/data';
import type { Workout } from '../../src/domain/types';

const U = '00000000-0000-4000-8000-0000000000e2';
const MON = '2026-12-07';
let n = 0;
let db: LocalDb;

async function seed(d: LocalDb): Promise<void> {
  for (const [table, rows] of Object.entries(starter) as [TableName, AnyRow[]][]) {
    await d.put(table, rows);
    await d.markClean(table, rows);
  }
}

const byName = (name: string): Workout => workouts().find((w) => w.name === name)!;

beforeEach(async () => {
  db = await openLocalDb(`data-${++n}-${Math.random()}`);
  await seed(db);
  await loadStore(db, U);
});

afterEach(() => setLocale('pt-BR'));

describe('data store', () => {
  it('picks the weekday workout unless the day chose another', async () => {
    expect(workouts().map((w) => w.name)).toEqual(['Treino A', 'Treino B', 'Treino C', 'Casa 1', 'Casa 2']);
    expect(workoutFor(MON)?.name).toBe('Treino A');
    await chooseWorkout(MON, byName('Treino B').id);
    expect(workoutFor(MON)?.name).toBe('Treino B');
    expect(sessionOn(MON)?.workoutId).toBe(byName('Treino B').id);
    expect(workoutFor('2026-12-12')).toBeNull();
    expect(workoutById('nope')).toBeNull();
  });

  it('lists exercises by mode', async () => {
    const a = byName('Treino A');
    const full = listExercises(a, 'full');
    expect(full.map((l) => l.exercise.slug)).toEqual(['sup', 'rem', 'agach', 'flex', 'elat', 'tpul', 'abd']);
    expect(full[0].key).toBe(full[0].we.id);
    expect(full[0].sets).toBe(4);
    const short = listExercises(a, 'short');
    expect(short).toHaveLength(5);
    expect(short[0].exercise.slug).toBe('sup');
    expect(short[0].sets).toBe(3);
    const alt = listExercises(a, 'alt');
    expect(alt[0].exercise.slug).toBe('sup_a');
    expect(alt[0].key.endsWith(':alt')).toBe(true);
    expect(alt[0].key).toBe(alt[0].we.id + ':alt');
    // home workouts are always full; gym ones follow the session
    expect(sessionOn(MON)).toBeNull();
    await setMode(MON, 'short');
    expect(sessionOn(MON)?.mode).toBe('short');
  });

  it('logSet creates the session and the set with deterministic ids', async () => {
    const l = listExercises(byName('Treino A'), 'full')[0];
    await logSet(MON, l, 0, 60, 8);
    const s = sessionOn(MON)!;
    expect(s.id).toBe(sessionId(U, MON));
    expect(s.workoutId).toBe(byName('Treino A').id);
    expect(s.mode).toBe('full');
    expect(setsOf(MON, l)[0]).toEqual({ kg: 60, reps: 8, done: true });
    expect(doneCount(MON, l)).toBe(1);
    const pendingSets = await db.dirty('set_logs');
    expect(pendingSets.map((r) => r.id)).toEqual([setLogId(s.id, l.we.id, l.exercise.id, 1)]);
    expect(pendingSets[0].user_id).toBe(U);
    expect((await db.dirty('sessions')).map((r) => r.id)).toEqual([s.id]);

    await unmarkSet(MON, l, 0);
    expect(setsOf(MON, l)[0]).toEqual({ kg: 60, reps: 8, done: false });
    expect(doneCount(MON, l)).toBe(0);
  });

  it('lastSets follows the performed exercise across workouts', async () => {
    const supA = listExercises(byName('Treino A'), 'full')[0];
    await logSet('2026-11-30', supA, 0, 60, 8);
    await logSet('2026-11-30', supA, 1, 62.5, 6);
    await chooseWorkout('2026-12-02', byName('Treino C').id);
    const supC = listExercises(workoutFor('2026-12-02')!, 'full')[0];
    expect(supC.we.id).not.toBe(supA.we.id);
    expect(supC.exercise.id).toBe(catalogExerciseId('sup'));
    const last = lastSets(supC.exercise.id, '2026-12-02');
    expect(last?.date).toBe('2026-11-30');
    expect(last?.sets).toEqual([{ kg: 60, reps: 8, done: true }, { kg: 62.5, reps: 6, done: true }]);
    expect(lastSets(supC.exercise.id, '2026-11-30')).toBeNull();
  });

  it('bestKgBefore is the heaviest done set of the exercise before a day', async () => {
    const supA = listExercises(byName('Treino A'), 'full')[0];
    expect(bestKgBefore(supA.exercise.id, MON)).toBeNull();
    await logSet('2026-11-23', supA, 0, 70, 5);
    await unmarkSet('2026-11-23', supA, 0);
    expect(bestKgBefore(supA.exercise.id, MON)).toBeNull();
    await logSet('2026-11-30', supA, 0, 60, 8);
    await logSet('2026-11-30', supA, 1, 62.5, 6);
    await chooseWorkout('2026-12-02', byName('Treino C').id);
    await logSet('2026-12-02', listExercises(workoutFor('2026-12-02')!, 'full')[0], 0, 65, 6);
    await logSet(MON, supA, 0, 80, 5);
    expect(bestKgBefore(supA.exercise.id, '2026-12-02')).toBe(62.5);
    expect(bestKgBefore(supA.exercise.id, MON)).toBe(65);
    const bw = listExercises(byName('Casa 1'), 'full')[0];
    await logSet('2026-12-01', bw, 0, null, 10);
    expect(bestKgBefore(bw.exercise.id, MON)).toBe(0);
  });

  it('body weight is one row per day', async () => {
    await saveBodyWeight(MON, 80);
    await saveBodyWeight(MON, 79.5);
    await saveBodyWeight('2026-12-01', 81);
    expect(bodyWeight(MON)).toBe(79.5);
    expect(bodyWeight('2026-12-08')).toBeNull();
    expect(bodyWeightSeries()).toEqual([['2026-12-01', 81], [MON, 79.5]]);
    const rows = (await db.all('body_weights')).filter((r) => r.date === MON);
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(bodyWeightId(U, MON));
    expect(rows[0].kg).toBe(79.5);
  });

  it('names follow the current language', () => {
    const sup = listExercises(byName('Treino A'), 'full')[0].exercise;
    setLocale('pt-BR');
    expect(exerciseName(sup)).toBe('Supino reto');
    setLocale('en');
    expect(exerciseName(sup)).toBe('Bench press');
    expect(exerciseName({ id: 'x', slug: null, name: 'My lift', unit: 'kg' })).toBe('My lift');
    expect(exerciseName({ id: 'y', slug: 'unknown', name: '', unit: 'kg' })).toBe('unknown');
  });

  it('finish and reopen', async () => {
    const l = listExercises(byName('Treino A'), 'full')[0];
    await logSet(MON, l, 0, 60, 8);
    await finishSession(MON);
    expect(sessionOn(MON)?.completedAt).toEqual(expect.any(Number));
    expect(completedDates()).toEqual([MON]);
    let row = (await db.all('sessions')).find((r) => r.id === sessionId(U, MON))!;
    expect(row.completed_at).toEqual(expect.any(String));
    expect(doneCount(MON, l)).toBe(1);
    await reopenSession(MON);
    expect(sessionOn(MON)?.completedAt).toBeNull();
    expect(completedDates()).toEqual([]);
    row = (await db.all('sessions')).find((r) => r.id === sessionId(U, MON))!;
    expect(row.completed_at).toBeNull();
    expect(doneCount(MON, l)).toBe(1);
  });

  it('notifies listeners on every write', async () => {
    let calls = 0;
    const off = onChange(() => calls++);
    const l = listExercises(byName('Treino A'), 'full')[0];
    await saveBodyWeight(MON, 80);
    expect(calls).toBe(1);
    await chooseWorkout(MON, byName('Treino A').id);
    expect(calls).toBe(2);
    await setMode(MON, 'alt');
    expect(calls).toBe(3);
    await logSet(MON, l, 0, 60, 8);
    expect(calls).toBe(4);
    await unmarkSet(MON, l, 0);
    expect(calls).toBe(5);
    await finishSession(MON);
    expect(calls).toBe(6);
    await reopenSession(MON);
    expect(calls).toBe(7);
    off();
    await saveBodyWeight(MON, 81);
    expect(calls).toBe(7);
  });

  it('home workouts are always full; gym ones follow the session', async () => {
    await setMode(MON, 'short');
    expect(modeFor(byName('Treino A'), MON)).toBe('short');
    expect(modeFor(byName('Casa 1'), MON)).toBe('full');
    expect(modeFor(byName('Treino A'), '2026-12-08')).toBe('full');
  });

  it('re-creating a soft-deleted day reuses its id and clears deleted_at', async () => {
    const id = sessionId(U, MON);
    const old = { id, user_id: U, date: MON, workout_id: null, mode: 'short', completed_at: '2026-12-07T20:00:00.000Z',
      created_at: '2026-12-07T10:00:00.000Z', updated_at: '2026-12-07T20:00:00.000Z', deleted_at: '2026-12-08T10:00:00.000Z' };
    await db.applyRemote('sessions', [old]);
    await applyRemoteChanges();
    expect(sessionOn(MON)).toBeNull();
    await logSet(MON, listExercises(byName('Treino A'), 'full')[0], 0, 50, 10);
    const row = (await db.all('sessions')).find((r) => r.id === id)!;
    expect(row.deleted_at).toBeNull();
    expect(row.completed_at).toBeNull();
    expect(row.created_at).toBe(old.created_at);
    expect(sessionOn(MON)?.mode).toBe('full');
  });

  it('applyRemoteChanges reloads memory from IndexedDB', async () => {
    await db.applyRemote('body_weights', [{ id: bodyWeightId(U, MON), user_id: U, date: MON, kg: 77,
      created_at: '2026-12-07T10:00:00.000Z', updated_at: '2026-12-07T10:00:00.000Z', deleted_at: null }]);
    expect(bodyWeight(MON)).toBeNull();
    await applyRemoteChanges();
    expect(bodyWeight(MON)).toBe(77);
  });

  it('importRows keeps the newest version and marks it pending', async () => {
    await saveBodyWeight(MON, 80);
    const older = { id: bodyWeightId(U, MON), user_id: U, date: MON, kg: 70,
      created_at: '2020-01-01T00:00:00.000Z', updated_at: '2020-01-01T00:00:00.000Z', deleted_at: null };
    const fresh = { id: bodyWeightId(U, '2026-12-01'), user_id: U, date: '2026-12-01', kg: 82,
      created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z', deleted_at: null };
    let calls = 0;
    const off = onChange(() => calls++);
    expect(await importRows({ body_weights: [older, fresh] })).toBe(1);
    off();
    expect(calls).toBe(1);
    expect(bodyWeight(MON)).toBe(80);
    expect(bodyWeight('2026-12-01')).toBe(82);
    expect((await db.dirty('body_weights')).map((r) => r.id).sort()).toEqual([older.id, fresh.id].sort());
  });

  const profile = (extra: Record<string, unknown> = {}): AnyRow => ({
    id: U, display_name: 'Ana', locale: 'pt-BR', weight_unit: 'kg', consent_at: '2026-12-01T10:00:00.000Z',
    terms_version: '2026-12', created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z',
    deleted_at: null, ...extra,
  });

  it('setProfileLocale never creates a profile row locally; applies it when the profile arrives', async () => {
    let calls = 0;
    const off = onChange(() => calls++);
    await setProfileLocale('es');
    expect(await db.all('profiles')).toHaveLength(0);
    expect(await db.pendingCount()).toBe(0);
    expect(calls).toBe(0);
    await db.applyRemote('profiles', [profile()]);
    await applyRemoteChanges();
    off();
    const [p] = await db.dirty('profiles');
    expect(p.locale).toBe('es');
    expect(p.consent_at).toBe('2026-12-01T10:00:00.000Z');
    expect(p.terms_version).toBe('2026-12');
    expect(p.display_name).toBe('Ana');
    expect(p.weight_unit).toBe('kg');
    expect(p.created_at).toBe('2026-12-01T10:00:00.000Z');
    expect(calls).toBe(1);
    expect(await db.getMeta('pendingLocale')).toBeNull();
  });

  it('a pending locale is applied by loadStore when the profile is already downloaded', async () => {
    await setProfileLocale('en');
    await db.applyRemote('profiles', [profile()]);
    await loadStore(db, U);
    expect((await db.dirty('profiles'))[0].locale).toBe('en');
  });

  it('setProfileLocale updates only locale and updated_at of an existing profile', async () => {
    await db.applyRemote('profiles', [profile()]);
    await applyRemoteChanges();
    await setProfileLocale('es');
    const [p] = await db.dirty('profiles');
    const { _dirty, locale, updated_at, ...rest } = p;
    const { locale: _l, updated_at: oldAt, ...before } = profile();
    expect(rest).toEqual(before);
    expect(locale).toBe('es');
    expect(updated_at > oldAt).toBe(true);
  });
});

describe('validation', () => {
  const first = () => listExercises(workouts()[0], 'full')[0];

  async function rejects(p: Promise<unknown>): Promise<void> {
    await expect(p).rejects.toBeInstanceOf(InvalidValueError);
  }

  it('logSet rejects values the server refuses, without touching memory or IndexedDB', async () => {
    let calls = 0;
    const off = onChange(() => calls++);
    const l = first();
    await rejects(logSet(MON, l, 0, -1, 8));
    await rejects(logSet(MON, l, 0, 1000.01, 8));
    await rejects(logSet(MON, l, 0, Number.NaN, 8));
    await rejects(logSet(MON, l, 0, 60, -1));
    await rejects(logSet(MON, l, 0, 60, 1001));
    await rejects(logSet(MON, l, 0, 60, 8.5));
    await rejects(logSet(MON, l, 0, 60, Number.NaN));
    await rejects(logSet(MON, l, -1, 60, 8));
    await rejects(logSet(MON, l, 20, 60, 8));
    await rejects(logSet(MON, l, 1.5, 60, 8));
    off();
    expect(calls).toBe(0);
    expect(sessionOn(MON)).toBeNull();
    expect(await db.pendingCount()).toBe(0);
  });

  it('logSet accepts the bounds and rounds kg to 2 decimals', async () => {
    const l = first();
    await logSet(MON, l, 0, 0, 0);
    await logSet(MON, l, 19, 1000, 1000);
    await logSet(MON, l, 1, null, 12);
    await logSet(MON, l, 2, 62.456, 8);
    const sets = setsOf(MON, l);
    expect(sets[0]).toEqual({ kg: 0, reps: 0, done: true });
    expect(sets[19]).toEqual({ kg: 1000, reps: 1000, done: true });
    expect(sets[1]).toEqual({ kg: null, reps: 12, done: true });
    expect(sets[2]?.kg).toBe(62.46);
    const stored = (await db.all('set_logs')).find((r) => r.set_number === 3)!;
    expect(stored.kg).toBe(62.46);
  });

  it('saveBodyWeight rejects zero, negatives, over 1000 and NaN; rounds kg', async () => {
    for (const kg of [0, -5, 1000.5, Number.NaN, Number.POSITIVE_INFINITY, 0.001]) {
      await rejects(saveBodyWeight(MON, kg));
    }
    expect(bodyWeight(MON)).toBeNull();
    expect(await db.pendingCount()).toBe(0);
    await saveBodyWeight(MON, 1000);
    expect(bodyWeight(MON)).toBe(1000);
    await saveBodyWeight(MON, 80.123);
    expect(bodyWeight(MON)).toBe(80.12);
  });

  it('importRows drops invalid rows and reports them', async () => {
    const at = '2026-12-01T10:00:00.000Z';
    const bw = (date: string, kg: number): AnyRow =>
      ({ id: bodyWeightId(U, date), user_id: U, date, kg, created_at: at, updated_at: at, deleted_at: null });
    const sid = sessionId(U, MON);
    const l = first();
    const set = (n: number, kg: number | null, reps: number | null): AnyRow => ({
      id: setLogId(sid, l.we.id, l.exercise.id, n), user_id: U, session_id: sid, workout_exercise_id: l.we.id,
      exercise_id: l.exercise.id, set_number: n, kg, reps, done: true, created_at: at, updated_at: at, deleted_at: null,
    });
    const invalid: [string, string][] = [];
    const session: AnyRow = {
      id: sid, user_id: U, date: MON, workout_id: workoutFor(MON)!.id, mode: 'full', completed_at: null,
      created_at: at, updated_at: at, deleted_at: null,
    };
    const taken = await importRows({
      sessions: [session], // the sets need their session (foreign key)
      body_weights: [bw('2026-12-01', 80.555), bw('2026-12-02', 0), bw('2026-12-03', 1001)],
      set_logs: [set(1, 60, 8), set(2, -1, 8), set(3, 60, 8.5), set(21, 60, 8), set(4, 60, 1001), set(5, null, null)],
    }, (table, row) => invalid.push([table, row.id]));
    expect(taken).toBe(4);
    expect(invalid).toHaveLength(6);
    expect(invalid.filter(([t]) => t === 'body_weights')).toHaveLength(2);
    expect(bodyWeight('2026-12-01')).toBe(80.56);
    expect(bodyWeight('2026-12-02')).toBeNull();
    expect((await db.dirty('set_logs')).map((r) => r.set_number).sort()).toEqual([1, 5]);
  });
});
