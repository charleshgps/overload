// Row types of the Supabase tables (supabase/migrations/0001_core.sql). Column names are the
// database's own (snake_case); timestamps and dates are ISO strings; numeric columns are numbers.

export type TableName =
  | 'profiles'
  | 'exercises'
  | 'exercise_translations'
  | 'workouts'
  | 'workout_exercises'
  | 'sessions'
  | 'set_logs'
  | 'body_weights';

/** Any row of any table, as the sync layer sees it. */
export type AnyRow = { id: string; updated_at: string; server_updated_at?: string; deleted_at?: string | null } & Record<string, unknown>;

export type Locale = 'pt-BR' | 'en' | 'es';

/** Sync columns present on every table. server_updated_at is set by the server only. */
interface Common {
  id: string;
  created_at: string;
  updated_at: string;
  server_updated_at?: string;
  deleted_at: string | null;
}

export interface ProfileRow extends Common {
  display_name: string | null;
  locale: Locale | null;
  weight_unit: 'kg' | 'lb';
  consent_at: string | null;
  terms_version: string | null;
}

export interface ExerciseRow extends Common {
  owner_id: string | null; // null = app catalog
  slug: string | null;
  name: string | null;
  muscle_group: string | null;
  unit: 'kg' | 's';
}

export interface ExerciseTranslationRow extends Common {
  exercise_id: string;
  locale: Locale;
  name: string;
  instructions: string | null;
}

export interface WorkoutRow extends Common {
  user_id: string;
  name: string;
  focus: string | null;
  weekday: number | null;
  location: 'gym' | 'home';
  position: number;
  archived: boolean;
  template_code: 'A' | 'B' | 'C' | 'H1' | 'H2' | null;
}

export interface WorkoutExerciseRow extends Common {
  user_id: string;
  workout_id: string;
  exercise_id: string;
  sets_count: number;
  rep_min: number;
  rep_max: number;
  rest_s: number;
  is_core: boolean;
  substitute_id: string | null;
  position: number;
}

export interface SessionRow extends Common {
  user_id: string;
  date: string; // YYYY-MM-DD
  workout_id: string | null;
  mode: 'full' | 'short' | 'alt';
  completed_at: string | null;
}

export interface SetLogRow extends Common {
  user_id: string;
  session_id: string;
  workout_exercise_id: string;
  exercise_id: string; // the exercise actually done (the substitute when one was used)
  set_number: number;
  kg: number | null;
  reps: number | null;
  done: boolean;
}

export interface BodyWeightRow extends Common {
  user_id: string;
  date: string; // YYYY-MM-DD
  kg: number;
}
