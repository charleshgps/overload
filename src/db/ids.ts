import { v5 as uuidv5 } from 'uuid';
import type { IsoDate } from '../lib/dates';

/** uuid v5 namespace for every deterministic id of the app. Never change it: ids are stored. */
export const NAMESPACE = '3b8e5d0a-6f43-4c2e-9d1b-7a5c0f2e8b91';

/** Id of an app catalog exercise, the same on every device and on the server. */
export function catalogExerciseId(slug: string): string {
  return uuidv5('exercise:' + slug, NAMESPACE);
}

/** Id of a user's session on a day: two devices logging the same day write the same row. */
export function sessionId(userId: string, date: IsoDate): string {
  return uuidv5(`session:${userId}:${date}`, NAMESPACE);
}

/** Id of a user's body weight on a day. */
export function bodyWeightId(userId: string, date: IsoDate): string {
  return uuidv5(`weight:${userId}:${date}`, NAMESPACE);
}

/** Id of one set, matching the unique (session_id, workout_exercise_id, exercise_id, set_number). */
export function setLogId(sessionId: string, workoutExerciseId: string, exerciseId: string, setNumber: number): string {
  return uuidv5(`set:${sessionId}:${workoutExerciseId}:${exerciseId}:${setNumber}`, NAMESPACE);
}

/** Random id for rows with no natural key (user workouts, custom exercises). */
export function newId(): string {
  return crypto.randomUUID();
}
