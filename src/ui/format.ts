import { getLocale } from '../i18n';
import { fromIso, type IsoDate } from '../lib/dates';
import { formatNum } from '../lib/numbers';
import type { SetLog } from '../domain/types';

export const fmt = (v: number | null, digits = 0): string => formatNum(v, getLocale(), digits);

/** Load in kg with one decimal only when it has a fraction (legacy `fmt(kg, kg%1?1:0)`). */
export const fmtKg = (v: number): string => fmt(v, v % 1 ? 1 : 0);

/** "60×8", or "8" when the set has no load. */
export const fmtSet = (z: SetLog): string => (z.kg != null ? `${fmtKg(z.kg)}×` : '') + (z.reps ?? '');

/** Rest time: "90 s" under two minutes, otherwise minutes in the current language ("2 min", "2,5 min"). */
export function formatRest(seconds: number): string {
  if (seconds < 120) return `${seconds} s`;
  return `${(seconds / 60).toLocaleString(getLocale(), { maximumFractionDigits: 2 })} min`;
}

const cap = (s: string): string => s.charAt(0).toLocaleUpperCase(getLocale()) + s.slice(1);

/** Day and month, e.g. 07/12 in pt-BR. */
export const shortDate = (d: IsoDate): string =>
  new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: '2-digit' }).format(fromIso(d));

export const weekdayLong = (d: IsoDate): string =>
  cap(new Intl.DateTimeFormat(getLocale(), { weekday: 'long' }).format(fromIso(d)));

export const weekdayShort = (d: IsoDate): string =>
  cap(new Intl.DateTimeFormat(getLocale(), { weekday: 'short' }).format(fromIso(d)).replace('.', '')).slice(0, 3);

/** Day, month and year in the current language, e.g. 10/12/2026 in pt-BR and 12/10/2026 in en. */
export const fullDate = (d: IsoDate): string =>
  new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: '2-digit', year: 'numeric' }).format(fromIso(d));
