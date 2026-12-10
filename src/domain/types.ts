export type WorkoutId = 'A' | 'B' | 'C' | 'H1' | 'H2';
export type Mode = 'full' | 'short' | 'alt';
export type Unit = 'reps' | 's';
// Stage 1 day records, still used by the views until they move to table rows.
export type {
  LegacySetLog as SetLog, LegacyDayRecord as DayRecord, LegacyDays as Days,
} from '../legacy/days';
