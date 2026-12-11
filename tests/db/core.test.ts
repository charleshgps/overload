// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import type { PGlite, Transaction } from '@electric-sql/pglite';
import { addAuthUser, asUser, createTestDb } from './harness';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const W1 = '10000000-0000-4000-8000-000000000001';
const W2 = '10000000-0000-4000-8000-000000000002';
const T1 = '20000000-0000-4000-8000-000000000001';
const S1 = '30000000-0000-4000-8000-000000000001';
const E1 = '40000000-0000-4000-8000-000000000001';
const WE1 = '50000000-0000-4000-8000-000000000001';

/** Deterministic uuid for bulk inserts: n in the last 12 hex digits. */
const uuid = (prefix: string, n: number) => `${prefix}000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

/** Either the superuser connection or a transaction opened by asUser. */
type Queryable = Pick<Transaction, 'query'>;

let db: PGlite;

beforeEach(async () => {
  db = await createTestDb();
  await addAuthUser(db, A);
  await addAuthUser(db, B);
  // Signup (0002) creates a profile and the starter workouts; these tests start from empty accounts.
  await db.exec('delete from workout_exercises; delete from workouts; delete from profiles;');
});

const insertWeight = (tx: Queryable, id: string, user: string, date: string, kg: number, updatedAt = 'now()') =>
  tx.query(`insert into body_weights (id, user_id, date, kg, updated_at) values ($1, $2, $3, $4, ${updatedAt})`, [
    id,
    user,
    date,
    kg,
  ]);

const insertWorkout = (tx: Queryable, id: string, user: string, name = 'Treino A') =>
  tx.query(`insert into workouts (id, user_id, name, updated_at) values ($1, $2, $3, now())`, [id, user, name]);

describe('core schema', () => {
  it('rls: a user cannot read or change another user rows', async () => {
    await asUser(db, A, (tx) => insertWeight(tx, W1, A, '2026-12-07', 99.4));
    expect((await asUser(db, B, (tx) => tx.query('select * from body_weights'))).rows).toHaveLength(0);
    await asUser(db, B, (tx) => tx.query(`update body_weights set kg = 1 where id = $1`, [W1]));
    expect((await db.query<{ kg: string }>('select kg from body_weights where id = $1', [W1])).rows[0].kg).toBe('99.40');
    await expect(asUser(db, B, (tx) => insertWeight(tx, W2, A, '2026-12-08', 1))).rejects.toThrow();
    // The owner still sees and changes their own row.
    expect((await asUser(db, A, (tx) => tx.query('select * from body_weights'))).rows).toHaveLength(1);
  });

  it('rls: profiles are visible only to their owner', async () => {
    await asUser(db, A, (tx) =>
      tx.query(`insert into profiles (id, display_name, locale, updated_at) values ($1, 'Ana', 'pt-BR', now())`, [A]),
    );
    expect((await asUser(db, B, (tx) => tx.query('select * from profiles'))).rows).toHaveLength(0);
    await expect(
      asUser(db, B, (tx) => tx.query(`insert into profiles (id, updated_at) values ($1, now())`, [A])),
    ).rejects.toThrow();
    const own = await asUser(db, A, (tx) => tx.query<{ weight_unit: string }>('select weight_unit from profiles'));
    expect(own.rows).toEqual([{ weight_unit: 'kg' }]);
  });

  it('rls: catalog is readable by everyone, own exercises only by the owner, translations read-only', async () => {
    await db.query(`insert into exercises (id, owner_id, slug, unit) values ($1, null, 'bench-press', 'kg')`, [E1]);
    await db.query(`insert into exercise_translations (id, exercise_id, locale, name) values ($1, $2, 'en', 'Bench press')`, [
      T1,
      E1,
    ]);
    const own = uuid('41', 1);
    await asUser(db, A, (tx) =>
      tx.query(`insert into exercises (id, owner_id, name, unit, updated_at) values ($1, $2, 'Remada', 'kg', now())`, [own, A]),
    );

    // The generated app catalog (0002) is left out of the counts.
    const visible = `select id from exercises where slug = 'bench-press' or owner_id is not null`;
    expect((await asUser(db, A, (tx) => tx.query(visible))).rows).toHaveLength(2);
    expect((await asUser(db, B, (tx) => tx.query(visible))).rows).toEqual([{ id: E1 }]);
    expect(
      (await asUser(db, B, (tx) => tx.query('select id from exercise_translations where exercise_id = $1', [E1]))).rows,
    ).toEqual([{ id: T1 }]);

    // Clients cannot write the app catalog or its translations.
    await expect(
      asUser(db, A, (tx) => tx.query(`insert into exercises (id, owner_id, slug, updated_at) values ($1, null, 'x', now())`, [uuid('41', 2)])),
    ).rejects.toThrow();
    await asUser(db, A, (tx) => tx.query(`update exercises set name = 'hacked' where id = $1`, [E1]));
    expect((await db.query('select name from exercises where id = $1', [E1])).rows).toEqual([{ name: null }]);
    await expect(
      asUser(db, A, (tx) =>
        tx.query(`insert into exercise_translations (id, exercise_id, locale, name) values ($1, $2, 'es', 'x')`, [uuid('21', 1), E1]),
      ),
    ).rejects.toThrow();
    await expect(
      asUser(db, A, (tx) => tx.query(`update exercise_translations set name = 'x' where id = $1`, [T1])),
    ).rejects.toThrow();
  });

  it('rls: no delete for clients', async () => {
    await asUser(db, B, (tx) => insertWeight(tx, W1, B, '2026-12-07', 80));
    await expect(asUser(db, B, (tx) => tx.query('delete from body_weights'))).rejects.toThrow(/permission denied/);
    expect((await db.query('select id from body_weights')).rows).toHaveLength(1);
  });

  it('older update is ignored', async () => {
    await asUser(db, A, (tx) => insertWeight(tx, W1, A, '2026-12-07', 80, `'2026-12-07T10:00:00Z'`));
    const kg = async () => (await db.query<{ kg: string }>('select kg from body_weights where id = $1', [W1])).rows[0].kg;

    await asUser(db, A, (tx) =>
      tx.query(`update body_weights set kg = 70, updated_at = '2026-12-07T09:00:00Z' where id = $1`, [W1]),
    );
    expect(await kg()).toBe('80.00');

    await asUser(db, A, (tx) =>
      tx.query(`update body_weights set kg = 81, updated_at = '2026-12-07T10:00:00Z' where id = $1`, [W1]),
    );
    expect(await kg()).toBe('81.00');

    await asUser(db, A, (tx) =>
      tx.query(`update body_weights set kg = 82, updated_at = '2026-12-07T11:00:00Z' where id = $1`, [W1]),
    );
    expect(await kg()).toBe('82.00');
  });

  it('older upsert is ignored on the on conflict path', async () => {
    const upsert = (kg: number, updatedAt: string) =>
      asUser(db, A, (tx) =>
        tx.query(
          `insert into body_weights (id, user_id, date, kg, updated_at) values ($1, $2, '2026-12-07', $3, $4)
           on conflict (id) do update set kg = excluded.kg, updated_at = excluded.updated_at`,
          [W1, A, kg, updatedAt],
        ),
      );
    await upsert(80, '2026-12-07T10:00:00Z');
    await upsert(70, '2026-12-07T09:00:00Z');
    expect((await db.query('select kg from body_weights where id = $1', [W1])).rows).toEqual([{ kg: '80.00' }]);
    await upsert(75, '2026-12-07T12:00:00Z');
    expect((await db.query('select kg from body_weights where id = $1', [W1])).rows).toEqual([{ kg: '75.00' }]);
  });

  it('server_updated_at is set by the server on every write', async () => {
    await asUser(db, A, (tx) =>
      tx.query(
        `insert into body_weights (id, user_id, date, kg, updated_at, server_updated_at)
         values ($1, $2, '2026-12-07', 80, now(), '2000-01-01')`,
        [W1, A],
      ),
    );
    const read = async () =>
      (await db.query<{ server_updated_at: Date }>('select server_updated_at from body_weights where id = $1', [W1])).rows[0]
        .server_updated_at;
    const first = await read();
    expect(first.getFullYear()).toBeGreaterThan(2000);

    await asUser(db, A, (tx) =>
      tx.query(`update body_weights set kg = 81, server_updated_at = '2000-01-01' where id = $1`, [W1]),
    );
    const second = await read();
    expect(second.getTime()).toBeGreaterThan(first.getTime());
  });

  it('user_id cannot be changed', async () => {
    await insertWeight(db, W1, A, '2026-12-07', 80);
    await expect(db.query('update body_weights set user_id = $1 where id = $2', [B, W1])).rejects.toThrow(/user_id/);
    await db.query(`insert into exercises (id, owner_id, name, updated_at) values ($1, $2, 'Remada', now())`, [E1, A]);
    await expect(db.query('update exercises set owner_id = $1 where id = $2', [B, E1])).rejects.toThrow(/owner_id/);
  });

  it('check constraints', async () => {
    await db.query(`insert into workouts (id, user_id, name, updated_at) values ($1, $2, 'A', now())`, [W1, A]);
    await db.query(`insert into sessions (id, user_id, date, workout_id, updated_at) values ($1, $2, '2026-12-07', $3, now())`, [
      S1,
      A,
      W1,
    ]);
    await db.query(`insert into exercises (id, owner_id, slug, updated_at) values ($1, null, 'bench', now())`, [E1]);
    await db.query(
      `insert into workout_exercises (id, user_id, workout_id, exercise_id, sets_count, rep_min, rep_max, rest_s, updated_at)
       values ($1, $2, $3, $4, 3, 8, 12, 90, now())`,
      [WE1, A, W1, E1],
    );
    const setLog = (n: number, kg: number | null, reps: number | null) =>
      db.query(
        `insert into set_logs (id, user_id, session_id, workout_exercise_id, exercise_id, set_number, kg, reps, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, now())`,
        [uuid('60', n), A, S1, WE1, E1, n, kg, reps],
      );

    await setLog(1, 1000, 1000);
    await setLog(2, null, null);
    await expect(setLog(3, 1001, 10)).rejects.toThrow(/check constraint/);
    await expect(setLog(4, 10, -1)).rejects.toThrow(/check constraint/);
    await expect(setLog(21, 10, 10)).rejects.toThrow(/check constraint/);
    await expect(db.query(`update sessions set mode = 'cheia' where id = $1`, [S1])).rejects.toThrow(/check constraint/);
    await expect(
      db.query(`insert into profiles (id, locale, updated_at) values ($1, 'fr', now())`, [A]),
    ).rejects.toThrow(/check constraint/);
    await expect(db.query(`update workouts set weekday = 7 where id = $1`, [W1])).rejects.toThrow(/check constraint/);
    await expect(db.query(`update workouts set name = $1 where id = $2`, ['x'.repeat(61), W1])).rejects.toThrow(
      /check constraint/,
    );
    await expect(db.query(`update workouts set name = '' where id = $1`, [W1])).rejects.toThrow(/check constraint/);
    await expect(db.query(`update workouts set template_code = 'D' where id = $1`, [W1])).rejects.toThrow(/check constraint/);
    await expect(
      db.query(`update workout_exercises set rep_min = 13 where id = $1`, [WE1]),
    ).rejects.toThrow(/check constraint/);
    await expect(
      db.query(`insert into body_weights (id, user_id, date, kg, updated_at) values ($1, $2, '2026-12-07', 0, now())`, [W2, A]),
    ).rejects.toThrow(/check constraint/);
  });

  it('check_same_owner blocks references to another user rows', async () => {
    await asUser(db, A, (tx) => insertWorkout(tx, W1, A));
    await expect(
      asUser(db, B, (tx) =>
        tx.query(`insert into sessions (id, user_id, date, workout_id, updated_at) values ($1, $2, '2026-12-07', $3, now())`, [
          S1,
          B,
          W1,
        ]),
      ),
    ).rejects.toThrow('foreign row of another user');

    // Own exercises of another user cannot be referenced either; catalog ones can.
    await db.query(`insert into exercises (id, owner_id, slug, updated_at) values ($1, null, 'bench', now())`, [E1]);
    const ownOfA = uuid('41', 1);
    await db.query(`insert into exercises (id, owner_id, name, updated_at) values ($1, $2, 'Remada', now())`, [ownOfA, A]);
    await asUser(db, B, (tx) => insertWorkout(tx, W2, B));
    const workoutExercise = (id: string, exercise: string, substitute: string | null) =>
      asUser(db, B, (tx) =>
        tx.query(
          `insert into workout_exercises (id, user_id, workout_id, exercise_id, substitute_id, sets_count, rep_min, rep_max, rest_s, updated_at)
           values ($1, $2, $3, $4, $5, 3, 8, 12, 90, now())`,
          [id, B, W2, exercise, substitute],
        ),
      );
    await expect(workoutExercise(uuid('50', 1), ownOfA, null)).rejects.toThrow('foreign row of another user');
    await expect(workoutExercise(uuid('50', 2), E1, ownOfA)).rejects.toThrow('foreign row of another user');
    await workoutExercise(WE1, E1, null);
  });

  it('limits: 31st workout is refused', async () => {
    await asUser(db, A, async (tx) => {
      for (let i = 1; i <= 30; i++) await insertWorkout(tx, uuid('70', i), A);
    });
    await expect(asUser(db, A, (tx) => insertWorkout(tx, uuid('70', 31), A))).rejects.toThrow('limit reached: workouts');

    // Re-sending an existing row through the upsert path is not a new row.
    await asUser(db, A, (tx) =>
      tx.query(
        `insert into workouts (id, user_id, name, updated_at) values ($1, $2, 'Renamed', now())
         on conflict (id) do update set name = excluded.name, updated_at = excluded.updated_at`,
        [uuid('70', 1), A],
      ),
    );

    await asUser(db, A, (tx) => tx.query(`update workouts set deleted_at = now(), updated_at = now() where id = $1`, [uuid('70', 2)]));
    await asUser(db, A, (tx) => insertWorkout(tx, uuid('70', 31), A));
  });
});

/** Superuser setup with triggers off, so bulk rows don't pay for per-row limit checks. */
const bulk = (sql: string, params: unknown[] = []) =>
  db.transaction(async (tx) => {
    await tx.exec('set local session_replication_role = replica');
    await tx.query(sql, params);
  });

/** A's workout W1, catalog exercise E1, workout exercise WE1 and session S1. */
async function seedHistory() {
  await db.query(`insert into exercises (id, owner_id, slug) values ($1, null, 'bench')`, [E1]);
  await db.query(`insert into workouts (id, user_id, name) values ($1, $2, 'A')`, [W1, A]);
  await db.query(
    `insert into workout_exercises (id, user_id, workout_id, exercise_id, sets_count, rep_min, rep_max, rest_s)
     values ($1, $2, $3, $4, 3, 8, 12, 90)`,
    [WE1, A, W1, E1],
  );
  await db.query(`insert into sessions (id, user_id, date, workout_id) values ($1, $2, '2026-12-07', $3)`, [S1, A, W1]);
}

describe('storage limits and history', () => {
  it('limits: reviving a deleted row over the live cap is refused', async () => {
    await bulk(`insert into workouts (user_id, name) select $1, 'w' || g from generate_series(1, 30) g`, [A]);
    await bulk(`insert into workouts (id, user_id, name, deleted_at) values ($1, $2, 'old', now())`, [W1, A]);
    await expect(
      asUser(db, A, (tx) => tx.query(`update workouts set deleted_at = null, updated_at = now() where id = $1`, [W1])),
    ).rejects.toThrow('limit reached: workouts');
    // Same through the sync upsert path.
    await expect(
      asUser(db, A, (tx) =>
        tx.query(
          `insert into workouts (id, user_id, name, updated_at, deleted_at) values ($1, $2, 'old', now(), null)
           on conflict (id) do update set deleted_at = excluded.deleted_at, updated_at = excluded.updated_at`,
          [W1, A],
        ),
      ),
    ).rejects.toThrow('limit reached: workouts');
  });

  it('limits: 4001st session and body weight are refused', async () => {
    await bulk(
      `insert into sessions (user_id, date) select $1, date '2000-01-01' + g from generate_series(1, 4000) g`,
      [A],
    );
    await bulk(
      `insert into body_weights (user_id, date, kg) select $1, date '2000-01-01' + g, 80 from generate_series(1, 4000) g`,
      [A],
    );
    await expect(
      asUser(db, A, (tx) =>
        tx.query(`insert into sessions (id, user_id, date, updated_at) values ($1, $2, '2026-12-07', now())`, [S1, A]),
      ),
    ).rejects.toThrow('limit reached: sessions');
    await expect(asUser(db, A, (tx) => insertWeight(tx, W1, A, '2026-12-07', 80))).rejects.toThrow(
      'limit reached: body_weights',
    );
  });

  it('limits: an insert and soft-delete loop on workouts stops at 300 rows in total', async () => {
    await bulk(
      `insert into workouts (user_id, name, deleted_at) select $1, 'w' || g, now() from generate_series(1, 300) g`,
      [A],
    );
    await expect(asUser(db, A, (tx) => insertWorkout(tx, W1, A))).rejects.toThrow('limit reached: workouts');
  });

  it('limits: the 201st set of a session is refused even when some are deleted', async () => {
    await seedHistory();
    await bulk(
      `insert into exercises (owner_id, slug) select null, 'x' || g from generate_series(1, 11) g`,
    );
    // 10 extra exercises x 20 sets = 200 rows, half of them soft-deleted.
    await bulk(
      `insert into set_logs (user_id, session_id, workout_exercise_id, exercise_id, set_number, deleted_at)
       select $1, $2, $3, e.id, n, case when n % 2 = 0 then now() end
       from (select id from exercises where slug like 'x%' order by slug limit 10) e, generate_series(1, 20) n`,
      [A, S1, WE1],
    );
    await expect(
      asUser(db, A, (tx) =>
        tx.query(
          `insert into set_logs (user_id, session_id, workout_exercise_id, exercise_id, set_number, updated_at)
           values ($1, $2, $3, $4, 1, now())`,
          [A, S1, WE1, E1],
        ),
      ),
    ).rejects.toThrow('limit reached: set_logs');
  });

  it('check_same_owner: a set log pointing to another user session is refused', async () => {
    await seedHistory();
    await asUser(db, B, (tx) => insertWorkout(tx, W2, B));
    const ownWe = uuid('50', 2);
    await asUser(db, B, (tx) =>
      tx.query(
        `insert into workout_exercises (id, user_id, workout_id, exercise_id, sets_count, rep_min, rep_max, rest_s, updated_at)
         values ($1, $2, $3, $4, 3, 8, 12, 90, now())`,
        [ownWe, B, W2, E1],
      ),
    );
    await expect(
      asUser(db, B, (tx) =>
        tx.query(
          `insert into set_logs (user_id, session_id, workout_exercise_id, exercise_id, set_number, updated_at)
           values ($1, $2, $3, $4, 1, now())`,
          [B, S1, ownWe, E1],
        ),
      ),
    ).rejects.toThrow('foreign row of another user');
  });

  it('history: hard-deleting a referenced exercise or workout fails', async () => {
    await seedHistory();
    await db.query(
      `insert into set_logs (user_id, session_id, workout_exercise_id, exercise_id, set_number) values ($1, $2, $3, $4, 1)`,
      [A, S1, WE1, E1],
    );
    await expect(db.query('delete from exercises where id = $1', [E1])).rejects.toThrow(/foreign key/);
    await expect(db.query('delete from workouts where id = $1', [W1])).rejects.toThrow(/foreign key/);
    await expect(db.query('delete from sessions where id = $1', [S1])).rejects.toThrow(/foreign key/);
    expect((await db.query('select id from set_logs')).rows).toHaveLength(1);
  });

  it('history: deleting the account removes all of its rows', async () => {
    await seedHistory();
    await db.query(
      `insert into set_logs (user_id, session_id, workout_exercise_id, exercise_id, set_number) values ($1, $2, $3, $4, 1)`,
      [A, S1, WE1, E1],
    );
    await db.query(`insert into exercises (owner_id, name) values ($1, 'Remada')`, [A]);
    await db.query('delete from auth.users where id = $1', [A]);
    for (const t of ['workouts', 'workout_exercises', 'sessions', 'set_logs']) {
      expect((await db.query(`select id from ${t}`)).rows).toHaveLength(0);
    }
    expect((await db.query('select id from exercises where owner_id is not null or id = $1', [E1])).rows).toEqual([
      { id: E1 },
    ]);
  });

  it('updated_at more than a day ahead is refused', async () => {
    await expect(
      asUser(db, A, (tx) => insertWeight(tx, W1, A, '2026-12-07', 80, `now() + interval '2 days'`)),
    ).rejects.toThrow('updated_at in the future');
    await asUser(db, A, (tx) => insertWeight(tx, W1, A, '2026-12-07', 80, `now() + interval '1 hour'`));
    await expect(
      asUser(db, A, (tx) =>
        tx.query(`update body_weights set kg = 81, updated_at = now() + interval '2 days' where id = $1`, [W1]),
      ),
    ).rejects.toThrow('updated_at in the future');
  });
});
