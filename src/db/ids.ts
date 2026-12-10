import { v5 as uuidv5 } from 'uuid';

/** uuid v5 namespace for every deterministic id of the app. Never change it: ids are stored. */
export const NAMESPACE = '3b8e5d0a-6f43-4c2e-9d1b-7a5c0f2e8b91';

/** Id of an app catalog exercise, the same on every device and on the server. */
export function catalogExerciseId(slug: string): string {
  return uuidv5('exercise:' + slug, NAMESPACE);
}
