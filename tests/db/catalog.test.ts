// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { addAuthUser, asUser, createTestDb } from './harness';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const FIXTURE_USER = '00000000-0000-4000-8000-0000000000e2';

type Row = Record<string, unknown>;
interface Starter {
  exercises: Row[];
  exercise_translations: Row[];
  workouts: Row[];
  workout_exercises: Row[];
}

let db: PGlite;

beforeEach(async () => {
  db = await createTestDb();
});

const slugOf = async (id: string | null) =>
  id === null ? null : (await db.query<{ slug: string }>('select slug from exercises where id = $1', [id])).rows[0].slug;

describe('catalog and starter workouts', () => {
  it('signup creates the profile and copies the five workouts in the user language', async () => {
    await addAuthUser(db, A, { locale: 'es', consent_at: '2026-12-10T12:00:00Z', terms_version: '0' });
    const p = (
      await db.query<{ locale: string; consent_at: Date; terms_version: string }>(
        'select locale, consent_at, terms_version from profiles where id = $1',
        [A],
      )
    ).rows[0];
    expect(p.locale).toBe('es');
    expect(p.consent_at.toISOString()).toBe('2026-12-10T12:00:00.000Z');
    expect(p.terms_version).toBe('0');
    const w = (
      await db.query<{ name: string; template_code: string; weekday: number; location: string; position: number }>(
        'select name, template_code, weekday, location, position from workouts where user_id = $1 order by position',
        [A],
      )
    ).rows;
    expect(w.map((r) => r.template_code)).toEqual(['A', 'B', 'C', 'H1', 'H2']);
    expect(w[0].name).toBe('Entrenamiento A');
    expect(w.map((r) => r.weekday)).toEqual([1, 3, 5, 2, 4]);
    expect(w.map((r) => r.location)).toEqual(['gym', 'gym', 'gym', 'home', 'home']);
    expect(w.map((r) => r.position)).toEqual([0, 1, 2, 3, 4]);
  });

  it('unknown locale falls back to en', async () => {
    await addAuthUser(db, A, { locale: 'fr' });
    expect((await db.query('select locale from profiles where id = $1', [A])).rows).toEqual([{ locale: 'en' }]);
    const w = await db.query<{ name: string }>(
      `select name from workouts where user_id = $1 and template_code = 'A'`,
      [A],
    );
    expect(w.rows).toEqual([{ name: 'Workout A' }]);
  });

  it('starter exercises match the app catalog', async () => {
    await addAuthUser(db, A, { locale: 'pt-BR' });
    const rows = (
      await db.query<{
        slug: string;
        sub: string | null;
        sets_count: number;
        rep_min: number;
        rep_max: number;
        rest_s: number;
        is_core: boolean;
        position: number;
      }>(
        `select e.slug, s.slug as sub, we.sets_count, we.rep_min, we.rep_max, we.rest_s, we.is_core, we.position
         from workout_exercises we
         join workouts w on w.id = we.workout_id
         join exercises e on e.id = we.exercise_id
         left join exercises s on s.id = we.substitute_id
         where w.user_id = $1 and w.template_code = 'A'
         order by we.position`,
        [A],
      )
    ).rows;
    expect(rows.map((r) => r.slug)).toEqual(['sup', 'rem', 'agach', 'flex', 'elat', 'tpul', 'abd']);
    expect(rows[0]).toEqual({
      slug: 'sup',
      sub: 'sup_a',
      sets_count: 4,
      rep_min: 6,
      rep_max: 10,
      rest_s: 150,
      is_core: true,
      position: 0,
    });
    // Home exercises have no substitute; timed ones are measured in seconds.
    const prancha = await db.query(
      `select e.unit, we.substitute_id from workout_exercises we join exercises e on e.id = we.exercise_id
       join workouts w on w.id = we.workout_id where w.user_id = $1 and e.slug = 'c_pra'`,
      [A],
    );
    expect(prancha.rows).toEqual([{ unit: 's', substitute_id: null }]);
  });

  it('catalog is readable by any signed-in user, translations in three languages', async () => {
    await addAuthUser(db, B);
    const ex = await asUser(db, B, (tx) =>
      tx.query<{ id: string; owner_id: string | null; unit: string }>(
        `select id, owner_id, unit from exercises where slug = 'sup'`,
      ),
    );
    expect(ex.rows).toHaveLength(1);
    expect(ex.rows[0].owner_id).toBeNull();
    expect(ex.rows[0].unit).toBe('kg');
    const tr = await asUser(db, B, (tx) =>
      tx.query<{ locale: string; name: string }>(
        'select locale, name from exercise_translations where exercise_id = $1 order by locale',
        [ex.rows[0].id],
      ),
    );
    expect(tr.rows).toEqual([
      { locale: 'en', name: 'Bench press' },
      { locale: 'es', name: 'Press de banca' },
      { locale: 'pt-BR', name: 'Supino reto' },
    ]);
  });

  it('a user cannot write to the app catalog', async () => {
    await addAuthUser(db, A);
    const res = await asUser(db, A, (tx) => tx.query(`update exercises set name = 'hacked' where owner_id is null`));
    expect(res.affectedRows).toBe(0);
    expect((await db.query(`select count(*)::int as n from exercises where name = 'hacked'`)).rows).toEqual([{ n: 0 }]);
  });

  it('clients cannot read the starter tables nor call the seed function', async () => {
    await addAuthUser(db, A);
    await expect(asUser(db, A, (tx) => tx.query('select * from starter_workouts'))).rejects.toThrow(/permission denied/);
    await expect(asUser(db, A, (tx) => tx.query('select * from starter_workout_exercises'))).rejects.toThrow(
      /permission denied/,
    );
    await expect(
      asUser(db, A, (tx) => tx.query(`select seed_starter_workouts($1, 'en')`, [A])),
    ).rejects.toThrow(/permission denied/);
  });

  it('generated fixture equals what the database seeds', async () => {
    const fixture = JSON.parse(
      readFileSync(fileURLToPath(new URL('../fixtures/starter.json', import.meta.url)), 'utf8'),
    ) as Starter;
    await addAuthUser(db, FIXTURE_USER, { locale: 'pt-BR' });

    // Catalog rows have fixed ids on both sides.
    const pick = (r: Row, keys: string[]) => Object.fromEntries(keys.map((k) => [k, r[k]]));
    const exKeys = ['id', 'owner_id', 'slug', 'name', 'muscle_group', 'unit', 'deleted_at'];
    const trKeys = ['id', 'exercise_id', 'locale', 'name', 'instructions', 'deleted_at'];
    const bySlug = (a: Row, b: Row) => (String(a.slug) < String(b.slug) ? -1 : 1);
    const dbEx = (await db.query<Row>(`select * from exercises`)).rows.sort(bySlug).map((r) => pick(r, exKeys));
    const fxEx = [...fixture.exercises].sort(bySlug).map((r) => pick(r, exKeys));
    expect(fxEx.map((r) => r.slug)).toEqual(dbEx.map((r) => r.slug));
    expect(fxEx).toEqual(dbEx);
    const byId = (a: Row, b: Row) => (String(a.id) < String(b.id) ? -1 : 1);
    const dbTr = (await db.query<Row>(`select * from exercise_translations`)).rows.sort(byId).map((r) => pick(r, trKeys));
    const fxTr = [...fixture.exercise_translations].sort(byId).map((r) => pick(r, trKeys));
    expect(fxTr).toEqual(dbTr);

    // The user's rows: same content, ids replaced by what they point to.
    const wKeys = ['user_id', 'name', 'focus', 'weekday', 'location', 'position', 'archived', 'template_code', 'deleted_at'];
    const dbW = (await db.query<Row>(`select * from workouts where user_id = $1 order by position`, [FIXTURE_USER])).rows;
    const fxW = [...fixture.workouts].sort((a, b) => Number(a.position) - Number(b.position));
    expect(fxW.map((r) => pick(r, wKeys))).toEqual(dbW.map((r) => pick(r, wKeys)));

    const fxSlug = new Map(fixture.exercises.map((e) => [e.id, e.slug]));
    const fxCode = new Map(fixture.workouts.map((w) => [w.id, w.template_code]));
    const dbCode = new Map(dbW.map((w) => [w.id, w.template_code]));
    const weKeys = ['user_id', 'sets_count', 'rep_min', 'rep_max', 'rest_s', 'is_core', 'position', 'deleted_at'];
    const dbWe = (
      await db.query<Row>(`select * from workout_exercises where user_id = $1`, [FIXTURE_USER])
    ).rows;
    const norm = async (rows: Row[], code: Map<unknown, unknown>, slug: (id: string | null) => Promise<unknown>) => {
      const out: Row[] = [];
      for (const r of rows) {
        out.push({
          ...pick(r, weKeys),
          workout: code.get(r.workout_id),
          exercise: await slug(r.exercise_id as string),
          substitute: await slug(r.substitute_id as string | null),
        });
      }
      const key = (r: Row) => `${String(r.workout)}:${String(r.position).padStart(3, '0')}`;
      return out.sort((x, y) => (key(x) < key(y) ? -1 : 1));
    };
    const fromFixture = await norm(fixture.workout_exercises, fxCode, async (id) => (id === null ? null : fxSlug.get(id)));
    const fromDb = await norm(dbWe, dbCode, slugOf);
    expect(fromFixture).toHaveLength(34);
    expect(fromFixture).toEqual(fromDb);

    // Every fixture row carries the common sync columns.
    for (const table of ['exercises', 'exercise_translations', 'workouts', 'workout_exercises'] as const) {
      for (const r of fixture[table]) {
        expect(r).toHaveProperty('created_at');
        expect(r).toHaveProperty('updated_at');
        expect(r.deleted_at).toBeNull();
      }
    }
  });
});
