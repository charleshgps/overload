import type { IsoDate } from '../lib/dates';

export type WorkoutId = 'A' | 'B' | 'C' | 'H1' | 'H2';
export type Mode = 'full' | 'short' | 'alt';
export type Unit = 'reps' | 's';
// Stage 1 day records, still used by the views until they move to table rows (Task 7/8).
export type { LegacySetLog, LegacyDayRecord as DayRecord, LegacyDays as Days } from '../legacy/days';

export interface Exercise { id: string; slug: string | null; name: string; unit: 'kg' | 's' }
export interface WorkoutExercise {
  id: string; exerciseId: string; substituteId: string | null; sets: number;
  repMin: number; repMax: number; restS: number; isCore: boolean; position: number;
}
export interface Workout {
  id: string; name: string; focus: string | null; weekday: number | null; location: 'gym' | 'home';
  position: number; templateCode: string | null; exercises: WorkoutExercise[];
}
/** One exercise as listed for a mode. key = we.id, or we.id + ':alt' when the substitute is shown. */
export interface Listed { we: WorkoutExercise; exercise: Exercise; sets: number; key: string }
export interface SetLog { kg: number | null; reps: number | null; done: boolean }
export interface Session { id: string; date: IsoDate; workoutId: string | null; mode: Mode; completedAt: number | null }
