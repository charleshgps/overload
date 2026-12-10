import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import starterJson from '../fixtures/starter.json';
import { openLocalDb, type LocalDb } from '../../src/db/local';
import type { AnyRow, ExerciseRow, TableName } from '../../src/db/rows';
import { catalogExerciseId, sessionId } from '../../src/db/ids';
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
      id: '00000000-0000-4000-8000-00000000d001', user_id: U, session_id: sid,
      workout_exercise_id: starter.workout_exercises[0].id, exercise_id: catalogExerciseId('sup'),
      set_number: 1, kg: 60, reps: 8, done: true, ...stamps,
    }],
    body_weights: [{ id: '00000000-0000-4000-8000-00000000e001', user_id: U, date: TODAY, kg: 99.4, ...stamps }],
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
