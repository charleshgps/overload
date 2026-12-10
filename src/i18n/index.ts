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

export function setLocale(l: Locale): void {
  current = l;
  document.documentElement.lang = l;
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
  setLocale(LOCALES.includes(saved as Locale) ? (saved as Locale) : detectLocale(langs));
}

export function t(key: string, params: Record<string, string | number> = {}): string {
  const raw = catalogs[current][key] ?? catalogs.en[key] ?? key;
  return raw.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? `{${k}}`));
}
