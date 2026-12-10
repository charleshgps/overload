import type { DayRecord, Days, LegacySetLog as SetLog, WorkoutId } from '../domain/types';
import { WEEKDAY_WORKOUT } from '../domain/workouts';
import { weekdayOf, type IsoDate } from '../lib/dates';
import { STORAGE_KEY, parseLegacyBackup, readLegacyStorage } from '../legacy/days';

export { STORAGE_KEY, normalizeDay } from '../legacy/days';

export function loadDays(): Days {
  return readLegacyStorage() ?? {};
}

export function saveDays(days: Days): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ days }));
    return true;
  } catch {
    return false;
  }
}

export const dayRecord = (days: Days, date: IsoDate): DayRecord => days[date] ?? {};

export function workoutFor(days: Days, date: IsoDate): WorkoutId | null {
  return dayRecord(days, date).wid ?? WEEKDAY_WORKOUT[weekdayOf(date)] ?? null;
}

export const setsOf = (days: Days, date: IsoDate, key: string): SetLog[] =>
  dayRecord(days, date).sets?.[key] ?? [];

export const doneCount = (days: Days, date: IsoDate, key: string): number =>
  setsOf(days, date, key).filter((s) => s && s.ok).length;

export function lastSets(days: Days, key: string, before: IsoDate): { date: IsoDate; sets: SetLog[] } | null {
  const dates = Object.keys(days)
    .filter((d) => d < before && setsOf(days, d, key).some((s) => s && s.ok))
    .sort();
  if (!dates.length) return null;
  const date = dates[dates.length - 1];
  return { date, sets: setsOf(days, date, key) };
}

export function updateDay(days: Days, date: IsoDate, fn: (d: DayRecord) => void): Days {
  const copy: DayRecord = JSON.parse(JSON.stringify(dayRecord(days, date)));
  fn(copy);
  return { ...days, [date]: copy };
}

export function buildBackup(days: Days, now: Date = new Date()): string {
  return JSON.stringify({ app: 'treino-roxo', v: 1, days, at: now.toISOString() }, null, 1);
}

export const parseBackup = parseLegacyBackup;

export const mergeDays = (base: Days, incoming: Days): Days => ({ ...base, ...incoming });
