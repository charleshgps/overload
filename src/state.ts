import { toIso, type IsoDate } from './lib/dates';

export interface AppState {
  openEx: string | null; // Listed.key of the open exercise card
  curSet: Record<string, number>; // Listed.key -> set index picked by the user
  draft: Record<string, { kg: number | null; r: number | null }>; // `${Listed.key}:${index}` -> typed values
  sig: string;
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
  date: toIso(new Date()),
  tab: 'treino',
  ready: false,
  msg: '',
  editPeso: false,
};
