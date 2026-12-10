import type { IsoDate } from '../lib/dates';
export type WorkoutId = 'A' | 'B' | 'C' | 'H1' | 'H2';
export type Mode = 'full' | 'short' | 'alt';
export type Unit = 'reps' | 's';
export interface SetLog { kg: number | null; r: number | null; ok: boolean }
export interface DayRecord {
  peso?: number | null;                 // morning body weight in kg
  wid?: WorkoutId;                      // workout chosen for the day (overrides the weekday plan)
  mode?: Mode;
  sets?: Record<string, SetLog[]>;      // key: exercise key ("sup" or "sup_a")
  fin?: number;                         // epoch ms when the workout was finished
}
export type Days = Record<IsoDate, DayRecord>;
