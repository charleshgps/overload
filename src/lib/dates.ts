export type IsoDate = string;

const pad = (n: number): string => String(n).padStart(2, '0');

export const toIso = (d: Date): IsoDate =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const fromIso = (s: IsoDate): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const shiftDays = (s: IsoDate, n: number): IsoDate => {
  const d = fromIso(s);
  d.setDate(d.getDate() + n);
  return toIso(d);
};

export const weekdayOf = (s: IsoDate): number => fromIso(s).getDay();

export const mondayOf = (s: IsoDate): IsoDate => shiftDays(s, -((weekdayOf(s) + 6) % 7));

export const isIsoDate = (v: unknown): v is IsoDate =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Reads a stored date written as ISO (YYYY-MM-DD) or in the legacy DD/MM/YYYY format. */
export function parseStoredDate(raw: string): IsoDate | null {
  if (isIsoDate(raw)) return raw;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** An ISO date that exists on the calendar (rejects 2026-02-31, 2026-13-45). */
export function isCalendarDate(v: unknown): v is IsoDate {
  if (!isIsoDate(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
