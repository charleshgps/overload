import { describe, it, expect, afterEach } from 'vitest';
import { parseStoredDate } from '../../src/lib/dates';
import { fullDate } from '../../src/ui/format';
import { setLocale } from '../../src/i18n';

afterEach(() => setLocale('pt-BR'));

describe('parseStoredDate', () => {
  it('reads ISO dates and the legacy DD/MM/YYYY format', () => {
    expect(parseStoredDate('2026-12-10')).toBe('2026-12-10');
    expect(parseStoredDate('10/12/2026')).toBe('2026-12-10');
    expect(parseStoredDate('nope')).toBeNull();
    expect(parseStoredDate('')).toBeNull();
  });
});

describe('fullDate', () => {
  it('formats day, month and year in the current language', () => {
    setLocale('pt-BR');
    expect(fullDate('2026-12-10')).toBe('10/12/2026');
    setLocale('en');
    expect(fullDate('2026-12-10')).toBe('12/10/2026');
    setLocale('es');
    expect(fullDate('2026-12-10')).toBe('10/12/2026');
  });
});
