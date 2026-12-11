import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import starterJson from '../fixtures/starter.json';
import { openLocalDb, type LocalDb } from '../../src/db/local';
import type { AnyRow, ExerciseRow, TableName } from '../../src/db/rows';
import { bodyWeightId, catalogExerciseId, sessionId, setLogId } from '../../src/db/ids';
import type { Listed } from '../../src/domain/types';
import { vEvol } from '../../src/features/evolucao/view';
import { importBackup, importMessage, vPlano } from '../../src/features/plano/view';
import { setLocale } from '../../src/i18n';
import { buildBackupV2, legacyContextFrom, parseAnyBackup } from '../../src/store/backup';
import {
  currentUserId, listExercises, loadStore, logSet, sessionOn, snapshot, workoutFor,
} from '../../src/store/data';

type Tables = Partial<Record<TableName, AnyRow[]>>;
const starter = starterJson as unknown as Record<TableName, AnyRow[]>;

const U = '00000000-0000-4000-8000-0000000000e2';
const OTHER = '00000000-0000-4000-8000-0000000000f3';
const NOW = '2026-12-10T12:00:00.000Z';
const TODAY = '2026-12-07'; // Monday: Workout A
const PREV = '2026-11-30';
let n = 0;

const ctx = () => legacyContextFrom(starter, U);
const stamps = { created_at: NOW, updated_at: NOW, deleted_at: null };

/** The user's rows of the starter fixture plus a log, a soft-deleted day and a custom exercise. */
function userTables(): Tables {
  const sid = sessionId(U, TODAY);
  const custom: AnyRow = {
    id: '00000000-0000-4000-8000-00000000c001', owner_id: U, slug: null, name: 'Meu exercício', muscle_group: null,
    unit: 'kg', ...stamps,
  };
  return {
    exercises: [custom],
    workouts: starter.workouts,
    workout_exercises: starter.workout_exercises,
    sessions: [
      { id: sid, user_id: U, date: TODAY, workout_id: starter.workouts[0].id, mode: 'full', completed_at: null, ...stamps },
      {
        id: sessionId(U, PREV), user_id: U, date: PREV, workout_id: null, mode: 'full', completed_at: null,
        ...stamps, deleted_at: NOW,
      },
    ],
    set_logs: [{
      id: setLogId(sid, starter.workout_exercises[0].id, catalogExerciseId('sup'), 1), user_id: U, session_id: sid,
      workout_exercise_id: starter.workout_exercises[0].id, exercise_id: catalogExerciseId('sup'),
      set_number: 1, kg: 60, reps: 8, done: true, ...stamps,
    }],
    body_weights: [{ id: bodyWeightId(U, TODAY), user_id: U, date: TODAY, kg: 99.4, ...stamps }],
  };
}

async function loadStarter(): Promise<LocalDb> {
  const db = await openLocalDb(`backup-${++n}-${Math.random()}`);
  for (const [table, rows] of Object.entries(starter) as [TableName, AnyRow[]][]) {
    await db.put(table, rows);
    await db.markClean(table, rows);
  }
  await loadStore(db, U);
  return db;
}

beforeEach(() => setLocale('pt-BR'));
afterEach(() => {
  vi.useRealTimers();
  setLocale('pt-BR');
});

describe('backup v2', () => {
  it('v2 backup round-trips user rows only', () => {
    const mine = userTables();
    const dirty = (rows: AnyRow[] = []) => rows.map((r) => ({ ...r, _dirty: 1 }));
    const input: Tables = {
      ...Object.fromEntries(Object.entries(mine).map(([t, rows]) => [t, dirty(rows)])),
      exercises: [...dirty(mine.exercises), ...starter.exercises],
      exercise_translations: starter.exercise_translations,
      profiles: [{ id: U, display_name: null, locale: 'pt-BR', weight_unit: 'kg', consent_at: NOW, terms_version: '1', ...stamps }],
    };
    const text = buildBackupV2(input, new Date(NOW));
    const file = JSON.parse(text);
    expect(file).toMatchObject({ app: 'overload', v: 2, at: NOW });
    expect(Object.keys(file.rows).sort()).toEqual(
      ['body_weights', 'exercises', 'sessions', 'set_logs', 'workout_exercises', 'workouts'],
    );
    expect(text).not.toContain('_dirty');
    expect(file.rows.exercises).toEqual(mine.exercises); // no catalog exercise
    expect(file.rows.sessions).toHaveLength(2); // the soft-deleted day is kept, so a restore keeps the deletion

    const back = parseAnyBackup(text, ctx(), NOW);
    expect(back.unmapped).toBe(0);
    expect(back.rows).toEqual(mine);
  });

  it('drops rows of other users and malformed rows, counting them; ignores unknown tables', () => {
    const good = userTables().body_weights![0];
    const text = JSON.stringify({
      app: 'overload', v: 2, at: NOW,
      rows: {
        body_weights: [
          good,
          { ...good, id: 'x1', user_id: OTHER },
          { ...good, id: 'x2', updated_at: 'yesterday' },
          { ...good, id: 'x3', date: '2026-02-31' },
          { ...good, id: 7 },
          'junk',
        ],
        exercises: [{ ...starter.exercises[0] }], // app catalog: not the user's
        exercise_translations: [starter.exercise_translations[0]],
        profiles: [{ id: U, updated_at: NOW }],
        secrets: [{ id: 'a', updated_at: NOW }],
        sessions: 'not a list',
      },
    });
    const { rows, unmapped } = parseAnyBackup(text, ctx(), NOW);
    expect(rows.body_weights).toEqual([good]);
    expect(rows.exercises ?? []).toEqual([]);
    expect(rows.exercise_translations).toBeUndefined();
    expect(rows.profiles).toBeUndefined();
    expect(unmapped).toBe(6); // 5 body weights + 1 catalog exercise
  });

  it('v1 legacy backup is converted', () => {
    const text = JSON.stringify({
      app: 'treino-roxo', v: 1, at: NOW,
      days: { '2026-12-09': { wid: 'B', mode: 'curto', sets: { pux_a: [{ kg: 40, r: 10, ok: true }] }, fin: 5 } },
    });
    const { rows, unmapped } = parseAnyBackup(text, ctx(), NOW);
    expect(unmapped).toBe(0);
    const b = starter.workouts.find((w) => w.template_code === 'B')!;
    expect(rows.sessions).toMatchObject([{ id: sessionId(U, '2026-12-09'), workout_id: b.id, mode: 'short' }]);
    expect(rows.set_logs).toMatchObject([{ exercise_id: catalogExerciseId('pux_a'), kg: 40, reps: 10, done: true }]);
  });

  it('rejects other files', () => {
    for (const text of [
      JSON.stringify({ app: 'other', v: 2, rows: {} }),
      JSON.stringify({ app: 'overload', v: 3, rows: {} }),
      JSON.stringify({ app: 'overload', v: 2, rows: [] }),
      JSON.stringify({ app: 'overload', v: 2 }),
      'null',
      '{not json',
    ]) {
      expect(() => parseAnyBackup(text, ctx(), NOW), text).toThrow('invalid-backup');
    }
  });

  it('builds the legacy context from the store rows, preferring catalog exercises by slug', () => {
    const c = legacyContextFrom(starter, U);
    expect(c.userId).toBe(U);
    expect(c.workoutsByCode.A?.id).toBe(starter.workouts[0].id);
    expect((c.exercisesBySlug.sup as ExerciseRow).id).toBe(catalogExerciseId('sup'));
    expect(c.workoutExercises).toHaveLength(starter.workout_exercises.length);
  });
});

describe('screens over the store', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T09:00:00`));
    await loadStarter();
  });

  const listed = (date: string, slug: string): Listed =>
    listExercises(workoutFor(date)!, 'full').find((l) => l.exercise.slug === slug)!;
  const cells = (html: string): string[][] => {
    const box = document.createElement('div');
    box.innerHTML = html;
    return [...box.querySelectorAll('section.card:last-of-type tr')].slice(1).map(
      (tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent ?? ''),
    );
  };

  it('evolution lists exercises in workout order', async () => {
    await logSet(PREV, listed(PREV, 'rem'), 0, 40, 10); // done first in time
    await logSet(TODAY, listed(TODAY, 'sup'), 0, 60, 8);
    await logSet(TODAY, listed(TODAY, 'sup'), 1, 62.5, 6);
    const rows = cells(vEvol());
    expect(rows.map((r) => r[0])).toEqual(['Supino reto', 'Remada guiada 45°']);
    expect(rows[0][1]).toContain('62,5 × 6');
    expect(rows[0][2]).toBe('62,5 kg');
  });

  it('plano builds the tables from the workouts, with formatRest and the synced backup text', () => {
    const box = document.createElement('div');
    box.innerHTML = vPlano();
    expect(box.querySelector('#lang')).not.toBeNull();
    const first = box.querySelector('section.card:nth-of-type(2)')!;
    expect(first.querySelector('h2')?.textContent).toBe('Treino A, peito, costas e pernas');
    const row = first.querySelectorAll('tr')[1];
    expect(row.textContent).toContain('Supino reto');
    expect(row.textContent).toContain('Substituto: Supino com halteres');
    expect(row.querySelectorAll('td')[1].textContent).toBe('4 × 6–10');
    expect(row.querySelectorAll('td')[2].textContent).toBe('2,5 min');
    expect(box.textContent).toContain('Seus registros ficam na sua conta e neste aparelho. O arquivo é uma cópia extra.');
    expect(box.textContent).not.toContain('iPhone');
    expect(box.querySelector('[data-a=logout]')).toBeNull();
    expect(box.querySelector('[data-a=export]')).not.toBeNull();
    expect(box.querySelector('[data-a=import]')).not.toBeNull();
  });

  it('import takes the rows and reports the ones left out', async () => {
    const text = JSON.stringify({
      app: 'treino-roxo', v: 1,
      days: {
        '2026-12-02': { wid: 'C', peso: 101, sets: { xyz: [{ kg: 1, r: 1, ok: true }], sup: [{ kg: 2000, r: 5, ok: true }] } },
      },
    });
    const res = await importBackup(text);
    // peso + session taken; 'xyz' unmapped; sup in Workout C... kg 2000 becomes null (no load), still a valid set
    expect(res.unmapped).toBe(1);
    expect(res.n).toBe(3);
    expect(sessionOn('2026-12-02')).not.toBeNull();
    expect(importMessage(res.n, res.unmapped)).toBe('3 registros importados. 1 registro ficou de fora.');
    expect(importMessage(2, 0)).toBe('2 registros importados');
  });

  it('import counts rows the store refuses as left out', async () => {
    const bw = userTables().body_weights![0];
    const text = JSON.stringify({ app: 'overload', v: 2, at: NOW, rows: { body_weights: [{ ...bw, kg: 5000 }] } });
    expect(await importBackup(text)).toEqual({ n: 0, unmapped: 1 });
  });

  it('export round-trips through import on the same store', async () => {
    vi.setSystemTime(new Date(NOW)); // after the fixture's updated_at, as on a real device
    await logSet(TODAY, listed(TODAY, 'sup'), 0, 60, 8);
    const text = buildBackupV2(snapshot(), new Date());
    expect(currentUserId()).toBe(U);
    const parsed = parseAnyBackup(text, legacyContextFrom(snapshot(), U), NOW);
    expect(parsed.unmapped).toBe(0);
    expect(parsed.rows.set_logs).toHaveLength(1);
    expect(parsed.rows.exercises ?? []).toEqual([]);
    expect(await importBackup(text)).toEqual({ n: 0, unmapped: 0 }); // nothing newer
  });
});

describe('without an account', () => {
  it('Evolução and Plano render with an empty store', async () => {
    vi.resetModules();
    const evol = await import('../../src/features/evolucao/view');
    const plano = await import('../../src/features/plano/view');
    const data = await import('../../src/store/data');
    expect(data.currentUserId()).toBe('');
    expect(() => evol.vEvol()).not.toThrow();
    expect(() => plano.vPlano()).not.toThrow();
    expect(evol.vEvol()).toContain('Registre séries');
  });
});

describe('v2 import keeps only rows the server accepts', () => {
  const AT = '2026-12-07T08:00:00.000Z';
  const st = { created_at: AT, updated_at: AT, deleted_at: null };
  const W = '00000000-0000-4000-8000-0000000000a1';
  const WE = '00000000-0000-4000-8000-0000000000b1';
  const EX = '00000000-0000-4000-8000-0000000000c1';
  const D = '2026-12-01';
  const SID = sessionId(U, D);

  /** A small valid data set: a custom exercise and workout, a day using them, and a weight. */
  function valid(): Tables {
    return {
      exercises: [{ id: EX, owner_id: U, slug: null, name: 'Meu exercício', muscle_group: 'costas', unit: 'kg', ...st }],
      workouts: [{
        id: W, user_id: U, name: 'Treino X', focus: 'tudo', weekday: 6, location: 'home', position: 9, archived: false,
        template_code: null, ...st,
      }],
      workout_exercises: [{
        id: WE, user_id: U, workout_id: W, exercise_id: EX, sets_count: 3, rep_min: 8, rep_max: 12, rest_s: 90,
        is_core: true, substitute_id: catalogExerciseId('sup'), position: 0, ...st,
      }],
      sessions: [{ id: SID, user_id: U, date: D, workout_id: W, mode: 'full', completed_at: AT, ...st }],
      set_logs: [{
        id: setLogId(SID, WE, EX, 1), user_id: U, session_id: SID, workout_exercise_id: WE, exercise_id: EX,
        set_number: 1, kg: 20, reps: 10, done: true, ...st,
      }],
      body_weights: [{ id: bodyWeightId(U, D), user_id: U, date: D, kg: 80, ...st }],
    };
  }
  const file = (rows: Tables): string => JSON.stringify({ app: 'overload', v: 2, at: AT, rows });
  const one = <T extends TableName>(table: T, patch: Record<string, unknown>): Tables => {
    const v = valid();
    return { ...v, [table]: [{ ...v[table]![0], ...patch }] };
  };

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T09:00:00Z`));
    await loadStarter();
  });

  it('a valid v2 file imports every row', async () => {
    expect(await importBackup(buildBackupV2(valid(), new Date()))).toEqual({ n: 6, unmapped: 0 });
    expect(sessionOn(D)?.workoutId).toBe(W);
  });

  it('refuses an updated_at more than a day ahead', async () => {
    const ahead = (h: number) => new Date(Date.parse(`${TODAY}T09:00:00Z`) + h * 3600e3).toISOString();
    const v = valid();
    const bw = v.body_weights![0];
    const rows = { body_weights: [
      { ...bw, updated_at: ahead(25) },
      { ...bw, id: bodyWeightId(U, '2026-12-02'), date: '2026-12-02', updated_at: ahead(23) },
    ] };
    expect(await importBackup(file(rows))).toEqual({ n: 1, unmapped: 1 });
  });

  it('refuses values outside the enums and ranges', async () => {
    const bad: [TableName, Record<string, unknown>][] = [
      ['sessions', { mode: 'medium' }],
      ['workouts', { location: 'beach' }],
      ['workouts', { weekday: 7 }],
      ['workouts', { template_code: 'Z' }],
      ['exercises', { unit: 'lb' }],
      ['workout_exercises', { sets_count: 0 }],
      ['workout_exercises', { rep_min: 13 }],
      ['workout_exercises', { rest_s: 3601 }],
      ['set_logs', { set_number: 21, id: setLogId(SID, WE, EX, 21) }],
    ];
    for (const [table, patch] of bad) {
      const v = one(table, patch);
      const res = await importBackup(file({ [table]: v[table] }));
      expect(res, `${table} ${JSON.stringify(patch)}`).toEqual({ n: 0, unmapped: 1 });
    }
  });

  it('refuses text longer than the columns allow', async () => {
    const bad: [TableName, Record<string, unknown>][] = [
      ['workouts', { name: 'x'.repeat(61) }],
      ['workouts', { name: '' }],
      ['workouts', { focus: 'x'.repeat(121) }],
      ['exercises', { name: 'x'.repeat(81) }],
      ['exercises', { muscle_group: 'x'.repeat(41) }],
    ];
    for (const [table, patch] of bad) {
      const res = await importBackup(file({ [table]: one(table, patch)[table] }));
      expect(res, `${table} ${JSON.stringify(patch)}`).toEqual({ n: 0, unmapped: 1 });
    }
    expect(await importBackup(file({ workouts: one('workouts', { name: 'é'.repeat(60) }).workouts }))).toEqual({ n: 1, unmapped: 0 });
  });

  it('refuses sessions, weights and sets whose id is not the deterministic one', async () => {
    const other = '00000000-0000-4000-8000-0000000000d9';
    for (const table of ['sessions', 'body_weights', 'set_logs'] as TableName[]) {
      const v = valid();
      const rows = { ...v, [table]: [{ ...v[table]![0], id: other }] };
      expect(await importBackup(file(rows)), table).toMatchObject({ unmapped: table === 'sessions' ? 2 : 1 });
    }
  });

  it('refuses dangling references, and children of a refused parent', async () => {
    const v = valid();
    // set without its session (neither in the file nor in the store)
    expect(await importBackup(file({ set_logs: v.set_logs }))).toEqual({ n: 0, unmapped: 1 });
    // session pointing to an unknown workout
    expect(await importBackup(file({ sessions: v.sessions }))).toEqual({ n: 0, unmapped: 1 });
    // workout exercise whose workout, exercise or substitute is unknown
    for (const patch of [
      { workout_id: '00000000-0000-4000-8000-0000000000a9' },
      { exercise_id: '00000000-0000-4000-8000-0000000000c9' },
      { substitute_id: '00000000-0000-4000-8000-0000000000c9' },
    ]) {
      expect(await importBackup(file({ ...v, workout_exercises: [{ ...v.workout_exercises![0], ...patch }], set_logs: [] })))
        .toMatchObject({ unmapped: 1 });
    }
  });

  it('a refused parent takes its children with it', async () => {
    const v = valid();
    const cascade = { ...v, workouts: [{ ...v.workouts![0], location: 'beach' }] };
    expect(await importBackup(file(cascade))).toEqual({ n: 2, unmapped: 4 }); // exercise + weight taken
  });

  it('accepts references to rows already in the store', async () => {
    const a = starter.workouts[0];
    const we = starter.workout_exercises[0];
    const sid = sessionId(U, D);
    const rows: Tables = {
      sessions: [{ id: sid, user_id: U, date: D, workout_id: a.id, mode: 'short', completed_at: null, ...st }],
      set_logs: [{
        id: setLogId(sid, we.id, we.exercise_id as string, 1), user_id: U, session_id: sid, workout_exercise_id: we.id,
        exercise_id: we.exercise_id, set_number: 1, kg: 50, reps: 8, done: true, ...st,
      }],
    };
    expect(await importBackup(file(rows))).toEqual({ n: 2, unmapped: 0 });
  });
});
