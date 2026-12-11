// Remote over Supabase (PostgREST). Row Level Security limits every query to the signed-in user;
// the server stamps server_updated_at and keeps the newest updated_at (supabase/migrations).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AnyRow, TableName } from '../db/rows';
import { AuthError, type Cursor, type Remote } from './engine';

interface PgError {
  message: string;
  code?: string;
}

function check(error: PgError | null, status: number, table: TableName): void {
  if (!error) return;
  // PGRST301/PGRST303: missing, invalid or expired JWT.
  if (status === 401 || error.code === 'PGRST301' || error.code === 'PGRST303') throw new AuthError(error.message);
  throw new Error(`${table}: ${error.message}`);
}

/** PostgREST filter value, quoted so ':' '.' and '+' in a timestamp are read literally. */
const q = (v: string): string => `"${v.replace(/"/g, '\\"')}"`;

export function supabaseRemote(client: SupabaseClient): Remote {
  async function requireSession(): Promise<void> {
    const { data } = await client.auth.getSession();
    if (!data.session) throw new AuthError('not signed in');
  }

  return {
    async push(table, rows) {
      await requireSession();
      const wire = rows.map(({ server_updated_at: _s, ...rest }) => {
        const { _dirty: _d, ...clean } = rest as AnyRow & { _dirty?: unknown };
        return clean;
      });
      const { error, status } = await client.from(table).upsert(wire, { onConflict: 'id' });
      check(error, status, table);
    },

    async pull(table, after: Cursor | null, limit) {
      await requireSession();
      let query = client.from(table).select('*');
      if (after) {
        // The engine's overlap start has no id: every row from that instant on.
        query = after.id
          ? query.or(`server_updated_at.gt.${q(after.at)},and(server_updated_at.eq.${q(after.at)},id.gt.${q(after.id)})`)
          : query.gte('server_updated_at', after.at);
      }
      const { data, error, status } = await query.order('server_updated_at').order('id').limit(limit);
      check(error, status, table);
      return (data ?? []) as AnyRow[];
    },
  };
}
