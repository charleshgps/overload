import type { DayRecord, Days, SetLog, WorkoutId } from '../domain/types';
import { WEEKDAY_WORKOUT, WORKOUTS, normalizeMode } from '../domain/workouts';
import { parseNum } from '../lib/numbers';
import { isIsoDate, weekdayOf, type IsoDate } from '../lib/dates';

export const STORAGE_KEY = 'treino-roxo';

const toSet = (raw: unknown): SetLog => {
  const z = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { kg: parseNum(z.kg), r: parseNum(z.r), ok: z.ok === true };
};

/** Copies a stored or imported day keeping only known fields with the right types (files may be edited by hand). */
export function normalizeDay(raw: unknown): DayRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const d: DayRecord = {};
  if ('peso' in r) d.peso = parseNum(r.peso);
  if (typeof r.wid === 'string' && Object.hasOwn(WORKOUTS, r.wid)) d.wid = r.wid as WorkoutId;
  if ('mode' in r) d.mode = normalizeMode(r.mode);
  if (r.sets && typeof r.sets === 'object' && !Array.isArray(r.sets)) {
    const sets: Record<string, SetLog[]> = {};
    for (const [k, v] of Object.entries(r.sets as Record<string, unknown>)) {
      if (Array.isArray(v)) sets[k] = v.map(toSet);
    }
    d.sets = sets;
  }
  if (typeof r.fin === 'number' && Number.isFinite(r.fin)) d.fin = r.fin;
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
