import { describe, it, expect, beforeEach } from 'vitest';
import { WORKOUTS, WEEKDAY_WORKOUT, listExercises, restSeconds, normalizeMode, exerciseName, workoutName } from '../../src/domain/workouts';
import { setLocale } from '../../src/i18n';

beforeEach(() => setLocale('pt-BR'));

describe('catalog', () => {
  it('maps weekdays to workouts', () => {
    expect(WEEKDAY_WORKOUT).toEqual({ 1: 'A', 2: 'H1', 3: 'B', 4: 'H2', 5: 'C' });
  });
  it('has the expected exercise counts', () => {
    expect(WORKOUTS.A.exercises).toHaveLength(7);
    expect(WORKOUTS.B.exercises).toHaveLength(7);
    expect(WORKOUTS.C.exercises).toHaveLength(10);
    expect(WORKOUTS.H1.exercises).toHaveLength(5);
    expect(WORKOUTS.H2.exercises).toHaveLength(5);
  });
});

describe('listExercises', () => {
  it('full mode lists everything with plain keys', () => {
    const l = listExercises('A', 'full');
    expect(l.map((e) => e.key)).toEqual(['sup', 'rem', 'agach', 'flex', 'elat', 'tpul', 'abd']);
  });
  it('short mode keeps only core exercises and caps sets at 3', () => {
    const l = listExercises('A', 'short');
    expect(l.map((e) => e.key)).toEqual(['sup', 'rem', 'agach', 'flex', 'tpul']);
    expect(l.find((e) => e.key === 'sup')?.sets).toBe(3);
    expect(l.find((e) => e.key === 'flex')?.sets).toBe(3);
  });
  it('alt mode swaps to the substitute exercise and key', () => {
    const l = listExercises('B', 'alt');
    expect(l[0].key).toBe('pux_a');
    expect(l[0].nameKey).toBe('ex.pux.alt');
  });
  it('home workouts have no substitutes', () => {
    expect(listExercises('H1', 'alt').map((e) => e.key)).toEqual(['c_rem', 'c_pon', 'c_fle', 'c_pra', 'c_pan']);
  });
  it('plank is measured in seconds', () => {
    expect(listExercises('H1', 'full').find((e) => e.key === 'c_pra')?.unit).toBe('s');
  });
});

describe('restSeconds', () => {
  it('averages ranges and converts minutes', () => {
    expect(restSeconds('60 s')).toBe(60);
    expect(restSeconds('2 min')).toBe(120);
    expect(restSeconds('2–3 min')).toBe(150);
    expect(restSeconds('60–90 s')).toBe(75);
  });
  it('keeps the display label on each exercise', () => {
    const sup = listExercises('A', 'full')[0];
    expect(sup.rest).toBe('2–3 min');
    expect(sup.restS).toBe(150);
  });
});

describe('normalizeMode', () => {
  it('reads legacy Portuguese values', () => {
    expect(normalizeMode('curto')).toBe('short');
    expect(normalizeMode('cheia')).toBe('alt');
    expect(normalizeMode('')).toBe('full');
    expect(normalizeMode(undefined)).toBe('full');
    expect(normalizeMode('short')).toBe('short');
  });
});

describe('names', () => {
  it('translates workout and exercise names', () => {
    expect(workoutName('A')).toBe('Treino A');
    expect(exerciseName(listExercises('A', 'full')[0])).toBe('Supino reto');
    setLocale('en');
    expect(workoutName('A')).toBe('Workout A');
    expect(exerciseName(listExercises('A', 'full')[0])).toBe('Bench press');
  });
});
