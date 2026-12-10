import ptBR from './pt-BR.json';
import en from './en.json';
import es from './es.json';

export type Locale = 'pt-BR' | 'en' | 'es';
export const LOCALES: Locale[] = ['pt-BR', 'en', 'es'];

const catalogs: Record<Locale, Record<string, string>> = { 'pt-BR': ptBR, en, es };
const STORAGE_KEY = 'overload-locale';
let current: Locale = 'pt-BR';

export function detectLocale(langs: readonly string[]): Locale {
  for (const l of langs) {
    const low = l.toLowerCase();
    if (low.startsWith('pt')) return 'pt-BR';
    if (low.startsWith('es')) return 'es';
    if (low.startsWith('en')) return 'en';
  }
  return 'en';
}

export const getLocale = (): Locale => current;

function applyLocale(l: Locale): void {
  current = l;
  document.documentElement.lang = l;
}

/** The user's choice: applies it and saves it for the next visits. */
export function setLocale(l: Locale): void {
  applyLocale(l);
  try {
    localStorage.setItem(STORAGE_KEY, l);
  } catch {
    /* storage unavailable: keep the choice in memory only */
  }
}

export function initLocale(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch {
    saved = null;
  }
  const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
  // A detected language is applied but not saved, so it keeps following the browser until the user picks one.
  applyLocale(LOCALES.includes(saved as Locale) ? (saved as Locale) : detectLocale(langs));
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  const raw = catalogs[current][key] ?? catalogs.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
}

/**
 * Plural-aware t(): uses `<key>.zero` for 0 when the catalog has it, otherwise
 * `<key>.<Intl plural category>`, falling back to `<key>.other`. Passes {n} to the text.
 */
export function tp(key: string, n: number, params: Record<string, string | number> = {}): string {
  const has = (k: string): boolean => k in catalogs[current] || k in catalogs.en;
  const zero = `${key}.zero`;
  const cat = `${key}.${new Intl.PluralRules(current).select(n)}`;
  const k = n === 0 && has(zero) ? zero : has(cat) ? cat : `${key}.other`;
  return t(k, { n, ...params });
}
