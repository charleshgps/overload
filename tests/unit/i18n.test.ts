import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ptBR from '../../src/i18n/pt-BR.json';
import en from '../../src/i18n/en.json';
import es from '../../src/i18n/es.json';
import { detectLocale, setLocale, getLocale, t, tp, initLocale } from '../../src/i18n';

describe('catalogs', () => {
  it('have exactly the same keys in all three languages', () => {
    const keys = (o: Record<string, string>) => Object.keys(o).sort();
    expect(keys(en)).toEqual(keys(ptBR));
    expect(keys(es)).toEqual(keys(ptBR));
  });
  it('have no empty values', () => {
    for (const cat of [ptBR, en, es]) {
      for (const [k, v] of Object.entries(cat)) expect(v.trim(), k).not.toBe('');
    }
  });
});

describe('t()', () => {
  beforeEach(() => {
    localStorage.clear();
    setLocale('pt-BR');
  });
  it('translates and interpolates', () => {
    expect(t('app.name')).toBe('Overload');
    setLocale('en');
    expect(t('common.of', { done: 1, total: 21 })).toBe('1 of 21');
    setLocale('pt-BR');
    expect(t('common.of', { done: 1, total: 21 })).toBe('1 de 21');
  });
  it('falls back to the key when missing everywhere', () => {
    expect(t('does.not.exist')).toBe('does.not.exist');
  });
  it('keeps unknown placeholders visible', () => {
    expect(t('common.of', { done: 1 })).toBe('1 de {total}');
  });
});

describe('detectLocale', () => {
  it('maps browser languages', () => {
    expect(detectLocale(['pt-BR', 'en'])).toBe('pt-BR');
    expect(detectLocale(['pt-PT'])).toBe('pt-BR');
    expect(detectLocale(['es-MX'])).toBe('es');
    expect(detectLocale(['en-GB'])).toBe('en');
    expect(detectLocale(['fr-FR', 'de'])).toBe('en');
    expect(detectLocale([])).toBe('en');
  });
});

describe('persistence', () => {
  it('saves the choice and restores it', () => {
    setLocale('es');
    expect(localStorage.getItem('overload-locale')).toBe('es');
    setLocale('pt-BR');
    localStorage.setItem('overload-locale', 'es'); // choice saved by an earlier session
    initLocale();
    expect(getLocale()).toBe('es');
    expect(document.documentElement.lang).toBe('es');
  });
});

describe('no hardcoded Portuguese in source', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) return f === 'i18n' ? [] : walk(p);
      return p.endsWith('.ts') ? [p] : [];
    });
  it('finds accented letters only inside src/i18n', () => {
    const offenders: string[] = [];
    for (const file of walk('src')) {
      readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/[áàâãéêíóôõúç]/i.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});

describe('first launch', () => {
  it('uses the browser language without saving it', () => {
    localStorage.clear();
    initLocale();
    expect(getLocale()).toBe('en'); // jsdom reports en-US
    expect(localStorage.getItem('overload-locale')).toBeNull();
  });
});

describe('tp() plurals', () => {
  beforeEach(() => setLocale('pt-BR'));
  it('picks the plural form for the language', () => {
    expect(tp('plano.imported', 0)).toBe('Nenhum registro importado');
    expect(tp('plano.imported', 1)).toBe('1 registro importado');
    expect(tp('plano.imported', 3)).toBe('3 registros importados');
    setLocale('en');
    expect(tp('plano.imported', 1)).toBe('1 record imported');
    expect(tp('plano.imported', 2)).toBe('2 records imported');
    setLocale('es');
    expect(tp('plano.imported', 1)).toBe('1 registro importado');
  });
});
