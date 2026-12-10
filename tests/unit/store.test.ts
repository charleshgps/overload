import { describe, it, expect, beforeEach } from 'vitest';
import {
  STORAGE_KEY, loadDays, saveDays, normalizeDay, workoutFor, setsOf, doneCount, lastSets,
  updateDay, buildBackup, parseBackup, mergeDays,
} from '../../src/store/days';
import type { Days } from '../../src/domain/types';

beforeEach(() => localStorage.clear());

const sample: Days = {
  '2026-12-07': { peso: 99.4, sets: { sup: [{ kg: 60, r: 8, ok: true }, { kg: 60, r: 7, ok: false }] }, fin: 1 },
  '2026-12-09': { wid: 'C', mode: 'short', sets: { sup: [{ kg: 62.5, r: 8, ok: true }] } },
};

describe('persistence', () => {
  it('saves and loads the legacy format', () => {
    expect(saveDays(sample)).toBe(true);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) as string)).toEqual({ days: sample });
    expect(loadDays()).toEqual(sample);
  });
  it('normalizes legacy Portuguese modes on load', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ days: { '2026-12-01': { mode: 'curto' }, '2026-12-02': { mode: 'cheia' } } }));
    const d = loadDays();
    expect(d['2026-12-01'].mode).toBe('short');
    expect(d['2026-12-02'].mode).toBe('alt');
  });
  it('survives corrupted storage', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    expect(loadDays()).toEqual({});
  });
});

describe('queries', () => {
  it('picks the workout by weekday unless overridden', () => {
    expect(workoutFor(sample, '2026-12-07')).toBe('A'); // Monday
    expect(workoutFor(sample, '2026-12-09')).toBe('C'); // Wednesday overridden
    expect(workoutFor(sample, '2026-12-12')).toBeNull(); // Saturday
  });
  it('counts only completed sets', () => {
    expect(setsOf(sample, '2026-12-07', 'sup')).toHaveLength(2);
    expect(doneCount(sample, '2026-12-07', 'sup')).toBe(1);
    expect(doneCount(sample, '2026-12-07', 'nope')).toBe(0);
  });
  it('finds the last session with completed sets before a date', () => {
    expect(lastSets(sample, 'sup', '2026-12-09')?.date).toBe('2026-12-07');
    expect(lastSets(sample, 'sup', '2026-12-07')).toBeNull();
  });
});

describe('updateDay', () => {
  it('returns a copy and leaves the original untouched', () => {
    const next = updateDay(sample, '2026-12-10', (d) => { d.peso = 98.9; });
    expect(next['2026-12-10'].peso).toBe(98.9);
    expect(sample['2026-12-10']).toBeUndefined();
  });
});

describe('backup', () => {
  it('round-trips', () => {
    const text = buildBackup(sample, new Date('2026-12-10T12:00:00Z'));
    const parsed = JSON.parse(text);
    expect(parsed.app).toBe('treino-roxo');
    expect(parsed.v).toBe(1);
    expect(parsed.at).toBe('2026-12-10T12:00:00.000Z');
    expect(parseBackup(text)).toEqual(sample);
  });
  it('rejects files from other apps and bad shapes', () => {
    expect(() => parseBackup('{"app":"other","days":{}}')).toThrow('invalid-backup');
    expect(() => parseBackup('not json')).toThrow('invalid-backup');
    expect(() => parseBackup('{"app":"treino-roxo"}')).toThrow('invalid-backup');
  });
  it('ignores entries whose key is not a date', () => {
    const text = JSON.stringify({ app: 'treino-roxo', v: 1, days: { '2026-12-01': { peso: 90 }, bad: { peso: 1 } } });
    expect(Object.keys(parseBackup(text))).toEqual(['2026-12-01']);
  });
  it('merges by day, incoming wins', () => {
    const merged = mergeDays({ '2026-12-01': { peso: 90 }, '2026-12-02': { peso: 91 } }, { '2026-12-02': { peso: 95 } });
    expect(merged).toEqual({ '2026-12-01': { peso: 90 }, '2026-12-02': { peso: 95 } });
  });
});

describe('normalizeDay', () => {
  it('rejects non-objects', () => {
    expect(normalizeDay(null)).toBeNull();
    expect(normalizeDay('x')).toBeNull();
  });
});

describe('normalizeDay types', () => {
  it('coerces numbers and drops markup from imported values', () => {
    const text = JSON.stringify({
      app: 'treino-roxo',
      v: 1,
      days: {
        '2026-12-01': {
          peso: '<img src=x onerror=alert(1)>',
          wid: '<b>',
          fin: 'x',
          sets: { sup: [{ kg: '60', r: '<script>', ok: 'yes' }, null], bad: 'nope' },
        },
        '2026-12-02': { peso: '99,4', wid: 'B', fin: 5, sets: { sup: [{ kg: 60, r: 8, ok: true }] } },
      },
    });
    const days = parseBackup(text);
    expect(days['2026-12-01']).toEqual({ peso: null, sets: { sup: [{ kg: 60, r: null, ok: false }, { kg: null, r: null, ok: false }] } });
    expect(days['2026-12-02']).toEqual({ peso: 99.4, wid: 'B', fin: 5, sets: { sup: [{ kg: 60, r: 8, ok: true }] } });
  });
});

describe('normalizeDay workout id', () => {
  it('ignores ids inherited from Object (constructor, toString, __proto__)', () => {
    const text = JSON.stringify({
      app: 'treino-roxo',
      days: { '2026-12-01': { wid: 'constructor' }, '2026-12-02': { wid: 'toString' }, '2026-12-03': { wid: '__proto__' } },
    });
    const days = parseBackup(text);
    expect(Object.values(days).map((d) => d.wid)).toEqual([undefined, undefined, undefined]);
  });
});
