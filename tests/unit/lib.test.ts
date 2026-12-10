import { describe, it, expect } from 'vitest';
import { toIso, fromIso, shiftDays, mondayOf, weekdayOf, isIsoDate } from '../../src/lib/dates';
import { parseNum, formatNum } from '../../src/lib/numbers';
import { esc } from '../../src/lib/html';

describe('dates', () => {
  it('round-trips ISO dates', () => {
    expect(toIso(fromIso('2026-12-10'))).toBe('2026-12-10');
  });
  it('shifts across month and year', () => {
    expect(shiftDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('finds the Monday of the week', () => {
    expect(mondayOf('2026-12-10')).toBe('2026-12-07'); // Thursday
    expect(mondayOf('2026-12-07')).toBe('2026-12-07'); // Monday
    expect(mondayOf('2026-12-13')).toBe('2026-12-07'); // Sunday
  });
  it('gives the weekday (0 = Sunday)', () => {
    expect(weekdayOf('2026-12-07')).toBe(1);
  });
  it('validates ISO dates', () => {
    expect(isIsoDate('2026-12-10')).toBe(true);
    expect(isIsoDate('10/12/2026')).toBe(false);
    expect(isIsoDate(null)).toBe(false);
  });
});

describe('numbers', () => {
  it('parses comma and dot decimals', () => {
    expect(parseNum('99,4')).toBe(99.4);
    expect(parseNum('99.4')).toBe(99.4);
    expect(parseNum('')).toBeNull();
    expect(parseNum(null)).toBeNull();
    expect(parseNum('abc')).toBeNull();
  });
  it('formats by locale', () => {
    expect(formatNum(99.4, 'pt-BR', 1)).toBe('99,4');
    expect(formatNum(99.4, 'en', 1)).toBe('99.4');
    expect(formatNum(null, 'en')).toBe('–');
  });
});

describe('html', () => {
  it('escapes special characters', () => {
    expect(esc('<a href="x">&\'')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
    expect(esc(null)).toBe('');
  });
});
