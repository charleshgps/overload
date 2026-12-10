import type { DayRecord, Days, SetLog, WorkoutId } from '../domain/types';
import { WEEKDAY_WORKOUT, normalizeMode } from '../domain/workouts';
import { isIsoDate, weekdayOf, type IsoDate } from '../lib/dates';

export const STORAGE_KEY = 'treino-roxo';

export function normalizeDay(raw: unknown): DayRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = { ...(raw as DayRecord) };
  if ('mode' in d) d.mode = normalizeMode(d.mode);
  return d;
}

function normalizeAll(raw: unknown): Days {
  const out: Days = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isIsoDate(k)) continue;
    const day = normalizeDay(v);
    if (day) out[k] = day;
  }
  return out;
}

export function loadDays(): Days {
  try {
    const j = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return normalizeAll(j?.days);
  } catch {
    return {};
  }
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

export function parseBackup(text: string): Days {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('invalid-backup');
  }
  const o = j as { app?: unknown; days?: unknown } | null;
  if (!o || o.app !== 'treino-roxo' || typeof o.days !== 'object' || o.days === null) {
    throw new Error('invalid-backup');
  }
  return normalizeAll(o.days);
}

export const mergeDays = (base: Days, incoming: Days): Days => ({ ...base, ...incoming });
