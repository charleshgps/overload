import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite, type Transaction } from '@electric-sql/pglite';

const preludePath = fileURLToPath(new URL('./prelude.sql', import.meta.url));
const migrationsDir = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url));

/** In-memory Postgres with the Supabase prelude and every migration applied in file-name order. */
export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create();
  await db.exec(readFileSync(preludePath, 'utf8'));
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    await db.exec(readFileSync(migrationsDir + file, 'utf8'));
  }
  return db;
}

/** Runs `fn` in a transaction as the signed-in user `uid`, the way PostgREST does. */
export function asUser<T>(db: PGlite, uid: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid })]);
    return fn(tx);
  });
}

export async function addAuthUser(db: PGlite, uid: string, meta: Record<string, unknown> = {}): Promise<void> {
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
    uid,
    `${uid}@test.local`,
    JSON.stringify(meta),
  ]);
}
