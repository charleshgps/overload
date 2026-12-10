import { describe, it, expect, beforeEach } from 'vitest';
import { WORKOUTS, WEEKDAY_WORKOUT, restSeconds, normalizeMode, workoutName } from '../../src/domain/workouts';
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

describe('restSeconds', () => {
  it('averages ranges and converts minutes', () => {
    expect(restSeconds('60 s')).toBe(60);
    expect(restSeconds('2 min')).toBe(120);
    expect(restSeconds('2–3 min')).toBe(150);
    expect(restSeconds('60–90 s')).toBe(75);
  });
  it('keeps the display label on each exercise', () => {
    const sup = WORKOUTS.A.exercises[0];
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
  it('translates workout names', () => {
    expect(workoutName('A')).toBe('Treino A');
    setLocale('en');
    expect(workoutName('A')).toBe('Workout A');
  });
});
