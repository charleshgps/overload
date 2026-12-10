import { t } from '../i18n';
import type { Mode, Unit, WorkoutId } from './types';

export interface ExerciseDef {
  id: string;
  sets: number;
  repMin: number;
  repMax: number;
  rest: string;   // display label, as in the legacy app ('2–3 min', '60–90 s')
  restS: number;  // seconds used by the rest timer (average of the label)
  core: boolean;
  hasAlt: boolean;
  unit: Unit;
}
export interface ListedExercise extends ExerciseDef {
  key: string;
  nameKey: string;
}
export interface WorkoutDef {
  id: WorkoutId;
  location: 'gym' | 'home';
  exercises: ExerciseDef[];
}

export function restSeconds(label: string): number {
  const nums = (label.match(/\d+/g) ?? ['60']).map(Number);
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  return Math.round(/min/.test(label) ? avg * 60 : avg);
}

const ex = (
  id: string, sets: number, repMin: number, repMax: number, rest: string,
  core: boolean, hasAlt: boolean, unit: Unit = 'reps',
): ExerciseDef => ({ id, sets, repMin, repMax, rest, restS: restSeconds(rest), core, hasAlt, unit });

export const WORKOUTS: Record<WorkoutId, WorkoutDef> = {
  A: { id: 'A', location: 'gym', exercises: [
    ex('sup', 4, 6, 10, '2–3 min', true, true), ex('rem', 4, 8, 12, '90 s', true, true),
    ex('agach', 3, 6, 10, '2–3 min', true, true), ex('flex', 3, 10, 15, '90 s', true, true),
    ex('elat', 3, 12, 20, '60 s', false, true), ex('tpul', 2, 10, 15, '60 s', true, true),
    ex('abd', 2, 10, 15, '60 s', false, true),
  ] },
  B: { id: 'B', location: 'gym', exercises: [
    ex('pux', 4, 8, 12, '2 min', true, true), ex('des', 3, 8, 12, '90 s', true, true),
    ex('stiff', 3, 8, 12, '2 min', true, true), ex('cross', 3, 12, 15, '60 s', true, true),
    ex('ext', 3, 10, 15, '90 s', false, true), ex('rosca', 3, 10, 12, '60 s', true, true),
    ex('pant', 3, 12, 15, '60 s', false, true),
  ] },
  C: { id: 'C', location: 'gym', exercises: [
    ex('sup', 3, 8, 12, '2 min', true, true), ex('cruc', 2, 12, 15, '60 s', false, true),
    ex('rem', 3, 10, 12, '90 s', true, true), ex('agach', 3, 8, 10, '2–3 min', true, true),
    ex('flex', 3, 10, 15, '90 s', true, true), ex('ext', 2, 12, 15, '60 s', false, true),
    ex('elat', 3, 12, 20, '60 s', false, true), ex('rosca', 2, 10, 12, '60 s', false, true),
    ex('fran', 2, 10, 15, '60 s', false, true), ex('pant', 3, 12, 15, '60 s', false, true),
  ] },
  H1: { id: 'H1', location: 'home', exercises: [
    ex('c_rem', 3, 8, 12, '60–90 s', true, false), ex('c_pon', 3, 12, 15, '60 s', true, false),
    ex('c_fle', 2, 8, 15, '60–90 s', true, false), ex('c_pra', 3, 30, 45, '60 s', true, false, 's'),
    ex('c_pan', 3, 15, 20, '45 s', true, false),
  ] },
  H2: { id: 'H2', location: 'home', exercises: [
    ex('c_bul', 3, 8, 12, '90 s', true, false), ex('c_sti', 3, 10, 12, '60–90 s', true, false),
    ex('c_ela', 3, 12, 20, '45 s', true, false), ex('c_pl', 2, 20, 30, '45 s', true, false, 's'),
    ex('c_inf', 3, 10, 15, '45 s', true, false),
  ] },
};

export const WEEKDAY_WORKOUT: Record<number, WorkoutId> = { 1: 'A', 2: 'H1', 3: 'B', 4: 'H2', 5: 'C' };

export function listExercises(id: WorkoutId, mode: Mode): ListedExercise[] {
  let list: ListedExercise[] = WORKOUTS[id].exercises.map((e) => ({ ...e, key: e.id, nameKey: `ex.${e.id}` }));
  if (mode === 'short') list = list.filter((e) => e.core).map((e) => ({ ...e, sets: Math.min(e.sets, 3) }));
  if (mode === 'alt') list = list.map((e) => (e.hasAlt ? { ...e, key: `${e.id}_a`, nameKey: `ex.${e.id}.alt` } : e));
  return list;
}

export function normalizeMode(raw: unknown): Mode {
  if (raw === 'curto' || raw === 'short') return 'short';
  if (raw === 'cheia' || raw === 'alt') return 'alt';
  return 'full';
}

export const exerciseName = (e: ListedExercise): string => t(e.nameKey);
export const workoutName = (id: WorkoutId): string => t(`workout.${id}.name`);
export const workoutFocus = (id: WorkoutId): string => t(`workout.${id}.focus`);
