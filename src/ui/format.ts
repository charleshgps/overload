import { getLocale } from '../i18n';
import { fromIso, type IsoDate } from '../lib/dates';
import { formatNum } from '../lib/numbers';
import type { SetLog } from '../domain/types';

export const fmt = (v: number | null, digits = 0): string => formatNum(v, getLocale(), digits);

/** Load in kg with one decimal only when it has a fraction (legacy `fmt(kg, kg%1?1:0)`). */
export const fmtKg = (v: number): string => fmt(v, v % 1 ? 1 : 0);

/** "60×8", or "8" when the set has no load. */
export const fmtSet = (z: SetLog): string => (z.kg != null ? `${fmtKg(z.kg)}×` : '') + z.r;

const cap = (s: string): string => s.charAt(0).toLocaleUpperCase(getLocale()) + s.slice(1);

/** Day and month, e.g. 07/12 in pt-BR. */
export const shortDate = (d: IsoDate): string =>
  new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: '2-digit' }).format(fromIso(d));

export const weekdayLong = (d: IsoDate): string =>
  cap(new Intl.DateTimeFormat(getLocale(), { weekday: 'long' }).format(fromIso(d)));

export const weekdayShort = (d: IsoDate): string =>
  cap(new Intl.DateTimeFormat(getLocale(), { weekday: 'short' }).format(fromIso(d)).replace('.', '')).slice(0, 3);
