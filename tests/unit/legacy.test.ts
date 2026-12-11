import { beforeEach, describe, expect, it } from 'vitest';
import {
  STORAGE_KEY, legacyToRows, normalizeDay, parseLegacyBackup, readLegacyStorage,
  type LegacyContext, type LegacyDays,
} from '../../src/legacy/days';
import type { ExerciseRow, SetLogRow, WorkoutExerciseRow, WorkoutRow } from '../../src/db/rows';
import starterJson from '../fixtures/starter.json';
import { bodyWeightId, catalogExerciseId, sessionId, setLogId } from '../../src/db/ids';

const starter = starterJson as unknown as {
  exercises: ExerciseRow[]; workouts: WorkoutRow[]; workout_exercises: WorkoutExerciseRow[];
};

const U = '00000000-0000-4000-8000-0000000000e2';
const NOW = '2026-12-10T12:00:00.000Z';

const ctx: LegacyContext = {
  userId: U,
  workoutsByCode: Object.fromEntries(starter.workouts.map((w) => [w.template_code as string, w])),
  workoutExercises: starter.workout_exercises,
  exercisesBySlug: Object.fromEntries(starter.exercises.map((e) => [e.slug as string, e])),
};

const workout = (code: string) => ctx.workoutsByCode[code];
const weOf = (code: string, slug: string) =>
  starter.workout_exercises.find(
    (we) => we.workout_id === workout(code).id && we.exercise_id === catalogExerciseId(slug),
  ) as WorkoutExerciseRow;

const logsOf = (rows: ReturnType<typeof legacyToRows>['rows']) => (rows.set_logs ?? []) as unknown as SetLogRow[];

beforeEach(() => localStorage.clear());

describe('legacyToRows', () => {
  it('converts weight, session, sets and completion', () => {
    const fin = Date.parse('2026-12-07T20:30:00.000Z');
    const days: LegacyDays = {
      '2026-12-07': {
        wid: 'A',
        peso: 99.4,
        sets: { sup: [{ kg: 60, r: 8, ok: true }, { kg: 60, r: 7, ok: false }] },
        fin,
      },
    };
    const { rows, unmapped } = legacyToRows(days, ctx, NOW);
    expect(unmapped).toBe(0);

    expect(rows.body_weights).toEqual([{
      id: bodyWeightId(U, '2026-12-07'), user_id: U, date: '2026-12-07', kg: 99.4,
      created_at: NOW, updated_at: NOW, deleted_at: null,
    }]);

    const sid = sessionId(U, '2026-12-07');
    expect(rows.sessions).toEqual([{
      id: sid, user_id: U, date: '2026-12-07', workout_id: workout('A').id, mode: 'full',
      completed_at: '2026-12-07T20:30:00.000Z', created_at: NOW, updated_at: NOW, deleted_at: null,
    }]);

    const we = weOf('A', 'sup');
    const logs = logsOf(rows);
    expect(logs).toHaveLength(2);
    expect(logs.map((l) => [l.set_number, l.kg, l.reps, l.done])).toEqual([[1, 60, 8, true], [2, 60, 7, false]]);
    for (const l of logs) {
      expect(l.id).toBe(setLogId(sid, we.id, catalogExerciseId('sup'), l.set_number));
      expect(l.session_id).toBe(sid);
      expect(l.workout_exercise_id).toBe(we.id);
      expect(l.exercise_id).toBe(catalogExerciseId('sup'));
      expect(l.user_id).toBe(U);
      expect(l.updated_at).toBe(NOW);
      expect(l.deleted_at).toBeNull();
    }
  });

  it('maps legacy modes and substitute keys', () => {
    const raw = { '2026-12-09': { wid: 'B', mode: 'cheia', sets: { pux_a: [{ kg: 40, r: 10, ok: true }] } } };
    const days = parseLegacyBackup(JSON.stringify({ app: 'treino-roxo', days: raw }));
    const { rows, unmapped } = legacyToRows(days, ctx, NOW);
    expect(unmapped).toBe(0);
    expect(rows.sessions?.[0].mode).toBe('alt');
    expect(rows.sessions?.[0].workout_id).toBe(workout('B').id);
    const [log] = logsOf(rows);
    expect(log.exercise_id).toBe(catalogExerciseId('pux_a'));
    expect(log.workout_exercise_id).toBe(weOf('B', 'pux').id);
  });

  it('uses the weekday workout when the day has no wid', () => {
    const days: LegacyDays = { '2026-12-07': { sets: { sup: [{ kg: 60, r: 8, ok: true }] } } }; // Monday
    const { rows } = legacyToRows(days, ctx, NOW);
    expect(rows.sessions?.[0].workout_id).toBe(workout('A').id);
    expect(rows.sessions?.[0].completed_at).toBeNull();
    expect(logsOf(rows)[0].workout_exercise_id).toBe(weOf('A', 'sup').id);
  });

  it('reports unmapped legacy sets', () => {
    const days = {
      '2026-12-07': { wid: 'A', sets: { xyz: [{ kg: 10, r: 5, ok: true }] } },
      '2026-12-08': { wid: 'Z', sets: { sup: [{ kg: 60, r: 8, ok: true }] } },
    } as unknown as LegacyDays;
    let out: ReturnType<typeof legacyToRows> | undefined;
    expect(() => { out = legacyToRows(days, ctx, NOW); }).not.toThrow();
    expect(out?.unmapped).toBe(2);
    expect(out?.rows.set_logs ?? []).toEqual([]);
    expect(out?.rows.sessions).toHaveLength(2);
  });

  it('drops impossible dates and counts their records as unmapped', () => {
    const days = {
      '2026-02-31': { wid: 'A', peso: 99, sets: { sup: [{ kg: 60, r: 8, ok: true }, {}] } },
      '2026-13-45': { peso: 98, sets: { sup: [{ kg: 60, r: 8, ok: true }] } },
      '2026-12-07': { wid: 'A', peso: 97, sets: { sup: [{ kg: 60, r: 8, ok: true }] } },
    } as unknown as LegacyDays;
    const { rows, unmapped } = legacyToRows(days, ctx, NOW);
    expect(unmapped).toBe(4); // per bad day: the weight and each non-empty set
    expect(rows.sessions?.map((s) => s.date)).toEqual(['2026-12-07']);
    expect(rows.body_weights?.map((b) => b.date)).toEqual(['2026-12-07']);
    expect(logsOf(rows).map((l) => l.session_id)).toEqual([sessionId(U, '2026-12-07')]);
  });

  it('counts body weights out of range as unmapped', () => {
    const days = { '2026-12-07': { peso: 0 }, '2026-12-08': { peso: 1200 }, '2026-12-09': { peso: null } } as unknown as LegacyDays;
    const { rows, unmapped } = legacyToRows(days, ctx, NOW);
    expect(unmapped).toBe(2);
    expect(rows.body_weights).toEqual([]);
  });

  it('skips empty positions and days with only a weight', () => {
    const days = {
      '2026-12-07': { wid: 'A', sets: { sup: [{}, { kg: 60, r: 8, ok: true }, null] } },
      '2026-12-08': { peso: 99 },
    } as unknown as LegacyDays;
    const { rows, unmapped } = legacyToRows(days, ctx, NOW);
    expect(unmapped).toBe(0);
    expect(logsOf(rows).map((l) => l.set_number)).toEqual([2]);
    expect(rows.sessions?.map((s) => s.date)).toEqual(['2026-12-07']);
    expect(rows.body_weights?.map((b) => b.date)).toEqual(['2026-12-08']);
  });

  it('gives the same ids on every run (two devices converge)', () => {
    const days: LegacyDays = { '2026-12-07': { wid: 'C', peso: 98, sets: { sup_a: [{ kg: 20, r: 12, ok: true }] }, fin: 1 } };
    const a = legacyToRows(days, ctx, NOW);
    const b = legacyToRows(days, ctx, '2026-12-11T08:00:00.000Z');
    const ids = (o: typeof a) => Object.values(o.rows).flat().map((r) => r.id);
    expect(ids(a)).toEqual(ids(b));
    expect(ids(a)).toHaveLength(3);
  });

  it('a finish time outside 0000..9999 leaves the day not completed instead of failing the import', () => {
    const days: LegacyDays = {
      '2026-12-07': { wid: 'A', fin: 1e17 }, // beyond what Date can hold
      '2026-12-08': { wid: 'B', fin: -8e15 }, // year -251540: Postgres would refuse it
      '2026-12-09': { wid: 'C', fin: 3e14 }, // year 11476
      '2026-12-10': { wid: 'A', fin: 1 },
    };
    const { rows } = legacyToRows(days, ctx, NOW);
    expect(rows.sessions?.map((s) => s.completed_at)).toEqual([null, null, null, '1970-01-01T00:00:00.001Z']);
  });
});

describe('legacy backups', () => {
  it('keeps accepting legacy backups and rejects others', () => {
    expect(() => parseLegacyBackup('{"app":"other","days":{}}')).toThrow('invalid-backup');
    expect(() => parseLegacyBackup('not json')).toThrow('invalid-backup');
    expect(() => parseLegacyBackup('{"app":"treino-roxo"}')).toThrow('invalid-backup');
    const days = parseLegacyBackup(JSON.stringify({
      app: 'treino-roxo', v: 1, days: { '2026-12-01': { sets: { sup: [{ kg: '<b>60</b>', r: 8, ok: true }] } } },
    }));
    expect(days['2026-12-01'].sets?.sup[0]).toEqual({ kg: null, r: 8, ok: true });
  });

  it('ignores entries whose key is not a date', () => {
    const text = JSON.stringify({ app: 'treino-roxo', v: 1, days: { '2026-12-01': { peso: 90 }, bad: { peso: 1 } } });
    expect(Object.keys(parseLegacyBackup(text))).toEqual(['2026-12-01']);
  });
});

describe('readLegacyStorage', () => {
  it('reads the old local storage key', () => {
    expect(readLegacyStorage()).toBeNull();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ days: { '2026-12-01': { mode: 'curto' } } }));
    expect(readLegacyStorage()).toEqual({ '2026-12-01': { mode: 'short' } });
  });
  it('returns null on corrupted storage', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(readLegacyStorage()).toBeNull();
  });
});

describe('normalizeDay', () => {
  it('rejects non-objects', () => {
    expect(normalizeDay(null)).toBeNull();
    expect(normalizeDay('x')).toBeNull();
  });

  it('coerces numbers and drops markup from imported values', () => {
    const text = JSON.stringify({
      app: 'treino-roxo',
      v: 1,
      days: {
        '2026-12-01': {
          peso: '<img src=x onerror=alert(1)>',
          wid: '<b>',
          fin: 'x',
          sets: { sup: [{ kg: '60', r: '<script>', ok: 'yes' }, null], bad: 'nope' },
        },
        '2026-12-02': { peso: '99,4', wid: 'B', fin: 5, sets: { sup: [{ kg: 60, r: 8, ok: true }] } },
      },
    });
    const days = parseLegacyBackup(text);
    expect(days['2026-12-01']).toEqual({ peso: null, sets: { sup: [{ kg: 60, r: null, ok: false }, { kg: null, r: null, ok: false }] } });
    expect(days['2026-12-02']).toEqual({ peso: 99.4, wid: 'B', fin: 5, sets: { sup: [{ kg: 60, r: 8, ok: true }] } });
  });

  it('ignores workout ids inherited from Object (constructor, toString, __proto__)', () => {
    const text = JSON.stringify({
      app: 'treino-roxo',
      days: { '2026-12-01': { wid: 'constructor' }, '2026-12-02': { wid: 'toString' }, '2026-12-03': { wid: '__proto__' } },
    });
    const days = parseLegacyBackup(text);
    expect(Object.values(days).map((d) => d.wid)).toEqual([undefined, undefined, undefined]);
  });
});
