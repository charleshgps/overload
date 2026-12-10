import type { DayRecord, Days } from './domain/types';
import { toIso, type IsoDate } from './lib/dates';
import { saveDays, updateDay } from './store/days';

export interface AppState {
  openEx: string | null;
  curSet: Record<string, number>;
  draft: Record<string, { kg: number | null; r: number | null }>;
  sig: string;
  days: Days;
  date: IsoDate;
  tab: 'treino' | 'evol' | 'plano';
  ready: boolean;
  msg: string; // catalog key of the warning shown above the screen, or ''
  editPeso: boolean;
}

export const S: AppState = {
  openEx: null,
  curSet: {},
  draft: {},
  sig: '',
  days: {},
  date: toIso(new Date()),
  tab: 'treino',
  ready: false,
  msg: '',
  editPeso: false,
};

/** Writes the current days to storage; shows the storage warning when the browser refuses. */
export function persist(): void {
  if (!saveDays(S.days)) S.msg = 'common.storageError';
}

/** Changes one day (on a copy) and persists. */
export function setDay(date: IsoDate, fn: (d: DayRecord) => void): void {
  S.days = updateDay(S.days, date, fn);
  persist();
}
