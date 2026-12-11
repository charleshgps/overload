import { toIso, type IsoDate } from './lib/dates';
import type { SyncStatus } from './sync/engine';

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
  sync: SyncStatus | null; // null while there is no account to sync
  signedIn: boolean; // a user is signed in on this device (meta userId)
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
  sync: null,
  signedIn: false,
};
