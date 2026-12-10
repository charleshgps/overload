# Overload etapa 1: base Vite + TypeScript com i18n (plano de implementação)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrar o app atual (um único `index.html`) para um projeto Vite + TypeScript modular, sem perder nenhuma função, com todos os textos em arquivos de tradução pt-BR, en e es.

**Architecture:** Projeto estático (sem servidor nesta etapa) publicado no GitHub Pages por GitHub Actions. O código atual é dividido em módulos por responsabilidade (`lib`, `i18n`, `domain`, `store`, `features`, `ui`). Os dados continuam no `localStorage` com o mesmo formato, para os backups e registros existentes continuarem válidos. A etapa 2 (conta e sincronização) vai plugar um banco por trás da camada `store`.

**Tech Stack:** Vite, TypeScript (modo estrito), Vitest (jsdom), Playwright, vite-plugin-pwa, `@fontsource-variable/archivo`. Node 22.

**Spec:** `docs/superpowers/specs/2026-12-10-overload-backend-design.md` (seções 8, 9, 12). Código-fonte atual, que é a referência do comportamento: `docs/legacy/treino-roxo-src.html` (números de linha abaixo se referem a esse arquivo).

## Global Constraints

- Identificadores de código, nomes de arquivos e comentários em **inglês**; nenhum texto visível ao usuário em português fora de `src/i18n/` (um teste garante isso).
- Três idiomas: `pt-BR` (padrão do app), `en` e `es`; reserva para qualquer outro idioma do navegador: `en`. Catálogos planos com chaves como `treino.progress`.
- TypeScript com `"strict": true`; sem `any` explícito.
- Identidade visual inalterada: fundo `#1d1745`, cartões `#271f5c`, campos `#3b3280`, texto `#e7e3ff`, destaque `#8f84ea`; fonte Archivo (variável, eixo de largura).
- Compatibilidade de dados: chave do `localStorage` `treino-roxo` com `{ "days": { "AAAA-MM-DD": {...} } }`; backup JSON `{ "app": "treino-roxo", "v": 1, "days": {...}, "at": "..." }`; credenciais do bloqueio local na chave `treino-auth`; sessão em `sessionStorage["tr-auth"]`. Registros antigos com `mode` em português (`"curto"`, `"cheia"`, `""`) continuam sendo lidos.
- Endereço publicado: `https://charleshgps.github.io/overload/` (Vite `base: '/overload/'`).
- Funciona offline depois da primeira abertura (service worker); sem chamadas a servidores nesta etapa.
- Todo trabalho acontece na branch `vite-migration`. A `main` continua servindo o app atual até a troca final (Task 9).

---

## File Structure

```
index.html                     entrada do Vite (containers vazios)
vite.config.ts                 base, PWA, Vitest
tsconfig.json
playwright.config.ts
public/                        icon-180.png icon-192.png icon-512.png
src/
  main.ts                      inicialização
  app.ts                       render, abas, navegação
  handlers.ts                  cliques e entradas (delegação de eventos)
  state.ts                     estado de tela (AppState)
  styles/app.css               CSS atual (movido)
  lib/dates.ts                 datas ISO
  lib/numbers.ts               parse e formatação numérica
  lib/html.ts                  escape de HTML
  i18n/index.ts                t(), detectLocale, setLocale
  i18n/pt-BR.json en.json es.json
  domain/types.ts              tipos de dados
  domain/workouts.ts           treinos, listExercises, restSeconds
  store/days.ts                leitura/escrita dos dias, backup
  features/treino/view.ts      tela Treino
  features/treino/progress.ts  barra de progresso
  features/evolucao/view.ts    tela Evolução
  features/plano/view.ts       tela Plano, idioma, backup
  features/auth-local/lock.ts  bloqueio local por senha
  ui/timer.ts                  cronômetro, bipe, tela ligada
  ui/toast.ts
tests/unit/                    Vitest
tests/e2e/                     Playwright
.github/workflows/deploy.yml
```

---

### Task 1: Esqueleto do projeto, CSS e publicação

**Files:**
- Create: `package.json` (via npm), `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/styles/app.css`, `public/icon-*.png`, `.github/workflows/deploy.yml`, `.gitignore`
- Modify/Remove: arquivos da raiz do app antigo (`index.html`, `sw.js`, `manifest.webmanifest`, `icon-*.png`, `.nojekyll`) são removidos **só nesta branch**.

**Interfaces:**
- Consumes: nada.
- Produces: `npm run build` gera `dist/`; `npm test` roda o Vitest; alias de teste em `tests/unit/**/*.test.ts`.

- [ ] **Step 1: Criar a branch e mover os ícones**

```bash
cd /home/claude/overload
git checkout -b vite-migration
mkdir -p public && git mv icon-180.png icon-192.png icon-512.png public/
git rm -q index.html sw.js manifest.webmanifest .nojekyll
```

- [ ] **Step 2: Iniciar o projeto e instalar dependências**

```bash
npm init -y
npm pkg set name=overload private=true type=module
npm pkg set scripts.dev=vite scripts.build="tsc --noEmit && vite build" scripts.preview="vite preview" scripts.test="vitest run" scripts.typecheck="tsc --noEmit" scripts.test:e2e="playwright test"
npm install -D vite vitest typescript jsdom @playwright/test vite-plugin-pwa
npm install @fontsource-variable/archivo
printf 'node_modules\ndist\ntest-results\nplaywright-report\n' > .gitignore
```

Expected: `package.json` com as dependências; sem erros do npm.

- [ ] **Step 3: Criar `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["vite/client"]
  },
  "include": ["src", "tests", "vite.config.ts", "playwright.config.ts"]
}
```

- [ ] **Step 4: Criar `vite.config.ts`**

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/overload/',
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts'],
  },
});
```

- [ ] **Step 5: Criar `index.html` (entrada do Vite)**

```html
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#1d1745">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Overload">
<link rel="apple-touch-icon" href="/overload/icon-180.png">
<link rel="icon" href="/overload/icon-192.png">
<title>Overload</title>
</head>
<body>
<main id="app" aria-live="polite"></main>
<nav id="nav"></nav>
<div id="toast" role="status" hidden></div>
<div id="timer" hidden><span id="tlabel"></span><b id="tleft"></b><button data-a="tadd" id="tadd"></button><button data-a="tstop" id="tstop"></button></div>
<script type="module" src="/src/main.ts"></script>
</body>
</html>
```

- [ ] **Step 6: Mover o CSS do app atual**

```bash
mkdir -p src/styles
sed -n '11,84p' docs/legacy/treino-roxo-src.html > src/styles/app.css
sed -i 's/\bArchivo\b/"Archivo Variable"/g' src/styles/app.css
grep -c 'Archivo Variable' src/styles/app.css
head -c 120 src/styles/app.css
```

Expected: contagem maior que 0; o arquivo começa com `:root{--bg:#1d1745`.

- [ ] **Step 7: Criar `src/main.ts` provisório**

```ts
import '@fontsource-variable/archivo/wdth.css';
import './styles/app.css';

const app = document.getElementById('app');
if (app) app.textContent = 'Overload';
```

- [ ] **Step 8: Criar o fluxo de publicação `.github/workflows/deploy.yml`**

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: true
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

Se as versões das ações estiverem antigas, usar a versão principal mais recente de cada uma. Se o push do arquivo de workflow for recusado (o token pode não ter permissão de `workflow`), pedir ao Charles para criar o arquivo pelo site do GitHub.

- [ ] **Step 9: Verificar o build**

Run: `npm run build`
Expected: termina sem erros e cria `dist/index.html`.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "chore: esqueleto Vite + TypeScript e fluxo de publicação"
```

---

### Task 2: Utilitários de data, número e HTML

**Files:**
- Create: `src/lib/dates.ts`, `src/lib/numbers.ts`, `src/lib/html.ts`
- Test: `tests/unit/lib.test.ts`

**Interfaces:**
- Produces:
  - `type IsoDate = string` (formato `AAAA-MM-DD`)
  - `toIso(d: Date): IsoDate`, `fromIso(s: IsoDate): Date`, `shiftDays(s: IsoDate, n: number): IsoDate`, `mondayOf(s: IsoDate): IsoDate`, `weekdayOf(s: IsoDate): number`, `isIsoDate(v: unknown): v is IsoDate`
  - `parseNum(v: unknown): number | null`, `formatNum(v: number | null, locale: string, digits?: number): string`
  - `esc(v: unknown): string`

- [ ] **Step 1: Escrever o teste que falha**

`tests/unit/lib.test.ts`:
```ts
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
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/unit/lib.test.ts`
Expected: FAIL (módulos não existem).

- [ ] **Step 3: Implementar**

`src/lib/dates.ts`:
```ts
export type IsoDate = string;

const pad = (n: number): string => String(n).padStart(2, '0');

export const toIso = (d: Date): IsoDate =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const fromIso = (s: IsoDate): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const shiftDays = (s: IsoDate, n: number): IsoDate => {
  const d = fromIso(s);
  d.setDate(d.getDate() + n);
  return toIso(d);
};

export const weekdayOf = (s: IsoDate): number => fromIso(s).getDay();

export const mondayOf = (s: IsoDate): IsoDate => shiftDays(s, -((weekdayOf(s) + 6) % 7));

export const isIsoDate = (v: unknown): v is IsoDate =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
```

`src/lib/numbers.ts`:
```ts
export const parseNum = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export const formatNum = (v: number | null, locale: string, digits = 0): string =>
  v == null
    ? '–'
    : v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
```

`src/lib/html.ts`:
```ts
const MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const esc = (v: unknown): string => String(v ?? '').replace(/[&<>"']/g, (c) => MAP[c]);
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/unit/lib.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib tests/unit/lib.test.ts && git commit -m "feat: utilitários de data, número e HTML"
```

---

### Task 3: Internacionalização (pt-BR, en, es)

**Files:**
- Create: `src/i18n/index.ts`, `src/i18n/pt-BR.json`, `src/i18n/en.json`, `src/i18n/es.json`
- Test: `tests/unit/i18n.test.ts`

**Interfaces:**
- Produces:
  - `type Locale = 'pt-BR' | 'en' | 'es'`, `const LOCALES: Locale[]`
  - `detectLocale(langs: readonly string[]): Locale`
  - `initLocale(): void` (lê `localStorage['overload-locale']`, senão `navigator.languages`)
  - `setLocale(l: Locale): void` (grava no `localStorage` e em `document.documentElement.lang`)
  - `getLocale(): Locale`
  - `t(key: string, params?: Record<string, string | number>): string` (reserva: `en`, depois a própria chave; troca `{nome}` pelos parâmetros)
- As tarefas 4 a 8 **adicionam chaves nos três arquivos JSON**; o teste de paridade exige as mesmas chaves nos três.

- [ ] **Step 1: Escrever os testes que falham**

`tests/unit/i18n.test.ts`:
```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import ptBR from '../../src/i18n/pt-BR.json';
import en from '../../src/i18n/en.json';
import es from '../../src/i18n/es.json';
import { detectLocale, setLocale, getLocale, t, initLocale } from '../../src/i18n';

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
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/unit/i18n.test.ts`
Expected: FAIL (módulos e JSON não existem).

- [ ] **Step 3: Criar os catálogos iniciais**

`src/i18n/pt-BR.json`:
```json
{
  "app.name": "Overload",
  "common.of": "{done} de {total}",
  "tab.treino": "Treino",
  "tab.evol": "Evolução",
  "tab.plano": "Plano",
  "lang.label": "Idioma",
  "lang.pt-BR": "Português (Brasil)",
  "lang.en": "English",
  "lang.es": "Español"
}
```

`src/i18n/en.json`:
```json
{
  "app.name": "Overload",
  "common.of": "{done} of {total}",
  "tab.treino": "Workout",
  "tab.evol": "Progress",
  "tab.plano": "Plan",
  "lang.label": "Language",
  "lang.pt-BR": "Português (Brasil)",
  "lang.en": "English",
  "lang.es": "Español"
}
```

`src/i18n/es.json`:
```json
{
  "app.name": "Overload",
  "common.of": "{done} de {total}",
  "tab.treino": "Entrenamiento",
  "tab.evol": "Progreso",
  "tab.plano": "Plan",
  "lang.label": "Idioma",
  "lang.pt-BR": "Português (Brasil)",
  "lang.en": "English",
  "lang.es": "Español"
}
```

- [ ] **Step 4: Implementar `src/i18n/index.ts`**

```ts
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
```

- [ ] **Step 5: Rodar e ver passar**

Run: `npx vitest run tests/unit/i18n.test.ts`
Expected: PASS (todos os testes, incluindo o de paridade e o de ausência de português fixo).

- [ ] **Step 6: Commit**

```bash
git add src/i18n tests/unit/i18n.test.ts && git commit -m "feat: internacionalização com pt-BR, en e es"
```

---

### Task 4: Treinos e regras de listagem

**Files:**
- Create: `src/domain/types.ts`, `src/domain/workouts.ts`
- Modify: `src/i18n/pt-BR.json`, `en.json`, `es.json` (nomes de treinos e exercícios)
- Test: `tests/unit/workouts.test.ts`

**Interfaces:**
- Consumes: `t`, `Locale` de `src/i18n`.
- Produces (`src/domain/types.ts`):
```ts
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
```
- Produces (`src/domain/workouts.ts`): `WORKOUTS: Record<WorkoutId, WorkoutDef>`, `WEEKDAY_WORKOUT: Record<number, WorkoutId>`, `listExercises(id: WorkoutId, mode: Mode): ListedExercise[]`, `restSeconds(label: string): number`, `exerciseName(e: ListedExercise): string`, `workoutName(id)`, `workoutFocus(id)`, `normalizeMode(raw: unknown): Mode`.

- [ ] **Step 1: Escrever o teste que falha**

`tests/unit/workouts.test.ts`:
```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { WORKOUTS, WEEKDAY_WORKOUT, listExercises, restSeconds, normalizeMode, exerciseName, workoutName } from '../../src/domain/workouts';
import { setLocale } from '../../src/i18n';

beforeEach(() => setLocale('pt-BR'));

describe('catalog', () => {
  it('maps weekdays to workouts', () => {
    expect(WEEKDAY_WORKOUT).toEqual({ 1: 'A', 2: 'H1', 3: 'B', 4: 'H2', 5: 'C' });
  });
  it('has the expected exercise counts', () => {
    expect(WORKOUTS.A.exercises).toHaveLength(7);
    expect(WORKOUTS.B.exercises).toHaveLength(7);
    expect(WORKOUTS.C.exercises).toHaveLength(10);
    expect(WORKOUTS.H1.exercises).toHaveLength(5);
    expect(WORKOUTS.H2.exercises).toHaveLength(5);
  });
});

describe('listExercises', () => {
  it('full mode lists everything with plain keys', () => {
    const l = listExercises('A', 'full');
    expect(l.map((e) => e.key)).toEqual(['sup', 'rem', 'agach', 'flex', 'elat', 'tpul', 'abd']);
  });
  it('short mode keeps only core exercises and caps sets at 3', () => {
    const l = listExercises('A', 'short');
    expect(l.map((e) => e.key)).toEqual(['sup', 'rem', 'agach', 'flex', 'tpul']);
    expect(l.find((e) => e.key === 'sup')?.sets).toBe(3);
    expect(l.find((e) => e.key === 'flex')?.sets).toBe(3);
  });
  it('alt mode swaps to the substitute exercise and key', () => {
    const l = listExercises('B', 'alt');
    expect(l[0].key).toBe('pux_a');
    expect(l[0].nameKey).toBe('ex.pux.alt');
  });
  it('home workouts have no substitutes', () => {
    expect(listExercises('H1', 'alt').map((e) => e.key)).toEqual(['c_rem', 'c_pon', 'c_fle', 'c_pra', 'c_pan']);
  });
  it('plank is measured in seconds', () => {
    expect(listExercises('H1', 'full').find((e) => e.key === 'c_pra')?.unit).toBe('s');
  });
});

describe('restSeconds', () => {
  it('averages ranges and converts minutes', () => {
    expect(restSeconds('60 s')).toBe(60);
    expect(restSeconds('2 min')).toBe(120);
    expect(restSeconds('2–3 min')).toBe(150);
    expect(restSeconds('60–90 s')).toBe(75);
  });
  it('keeps the display label on each exercise', () => {
    const sup = listExercises('A', 'full')[0];
    expect(sup.rest).toBe('2–3 min');
    expect(sup.restS).toBe(150);
  });
});

describe('normalizeMode', () => {
  it('reads legacy Portuguese values', () => {
    expect(normalizeMode('curto')).toBe('short');
    expect(normalizeMode('cheia')).toBe('alt');
    expect(normalizeMode('')).toBe('full');
    expect(normalizeMode(undefined)).toBe('full');
    expect(normalizeMode('short')).toBe('short');
  });
});

describe('names', () => {
  it('translates workout and exercise names', () => {
    expect(workoutName('A')).toBe('Treino A');
    expect(exerciseName(listExercises('A', 'full')[0])).toBe('Supino reto');
    setLocale('en');
    expect(workoutName('A')).toBe('Workout A');
    expect(exerciseName(listExercises('A', 'full')[0])).toBe('Bench press');
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/unit/workouts.test.ts`
Expected: FAIL.

- [ ] **Step 3: Criar `src/domain/types.ts`** com o conteúdo exato listado em **Interfaces** acima.

- [ ] **Step 4: Criar `src/domain/workouts.ts`**

```ts
import { t } from '../i18n';
import type { Mode, Unit, WorkoutId } from './types';

export interface ExerciseDef {
  id: string;
  sets: number;
  repMin: number;
  repMax: number;
  rest: string;   // display label, as in the legacy app ('2–3 min', '60–90 s')
  restS: number;  // seconds used by the rest timer (average of the label)
  core: boolean;
  hasAlt: boolean;
  unit: Unit;
}
export interface ListedExercise extends ExerciseDef {
  key: string;
  nameKey: string;
}
export interface WorkoutDef {
  id: WorkoutId;
  location: 'gym' | 'home';
  exercises: ExerciseDef[];
}

export function restSeconds(label: string): number {
  const nums = (label.match(/\d+/g) ?? ['60']).map(Number);
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  return Math.round(/min/.test(label) ? avg * 60 : avg);
}

const ex = (
  id: string, sets: number, repMin: number, repMax: number, rest: string,
  core: boolean, hasAlt: boolean, unit: Unit = 'reps',
): ExerciseDef => ({ id, sets, repMin, repMax, rest, restS: restSeconds(rest), core, hasAlt, unit });

export const WORKOUTS: Record<WorkoutId, WorkoutDef> = {
  A: { id: 'A', location: 'gym', exercises: [
    ex('sup', 4, 6, 10, '2–3 min', true, true), ex('rem', 4, 8, 12, '90 s', true, true),
    ex('agach', 3, 6, 10, '2–3 min', true, true), ex('flex', 3, 10, 15, '90 s', true, true),
    ex('elat', 3, 12, 20, '60 s', false, true), ex('tpul', 2, 10, 15, '60 s', true, true),
    ex('abd', 2, 10, 15, '60 s', false, true),
  ] },
  B: { id: 'B', location: 'gym', exercises: [
    ex('pux', 4, 8, 12, '2 min', true, true), ex('des', 3, 8, 12, '90 s', true, true),
    ex('stiff', 3, 8, 12, '2 min', true, true), ex('cross', 3, 12, 15, '60 s', true, true),
    ex('ext', 3, 10, 15, '90 s', false, true), ex('rosca', 3, 10, 12, '60 s', true, true),
    ex('pant', 3, 12, 15, '60 s', false, true),
  ] },
  C: { id: 'C', location: 'gym', exercises: [
    ex('sup', 3, 8, 12, '2 min', true, true), ex('cruc', 2, 12, 15, '60 s', false, true),
    ex('rem', 3, 10, 12, '90 s', true, true), ex('agach', 3, 8, 10, '2–3 min', true, true),
    ex('flex', 3, 10, 15, '90 s', true, true), ex('ext', 2, 12, 15, '60 s', false, true),
    ex('elat', 3, 12, 20, '60 s', false, true), ex('rosca', 2, 10, 12, '60 s', false, true),
    ex('fran', 2, 10, 15, '60 s', false, true), ex('pant', 3, 12, 15, '60 s', false, true),
  ] },
  H1: { id: 'H1', location: 'home', exercises: [
    ex('c_rem', 3, 8, 12, '60–90 s', true, false), ex('c_pon', 3, 12, 15, '60 s', true, false),
    ex('c_fle', 2, 8, 15, '60–90 s', true, false), ex('c_pra', 3, 30, 45, '60 s', true, false, 's'),
    ex('c_pan', 3, 15, 20, '45 s', true, false),
  ] },
  H2: { id: 'H2', location: 'home', exercises: [
    ex('c_bul', 3, 8, 12, '90 s', true, false), ex('c_sti', 3, 10, 12, '60–90 s', true, false),
    ex('c_ela', 3, 12, 20, '45 s', true, false), ex('c_pl', 2, 20, 30, '45 s', true, false, 's'),
    ex('c_inf', 3, 10, 15, '45 s', true, false),
  ] },
};

export const WEEKDAY_WORKOUT: Record<number, WorkoutId> = { 1: 'A', 2: 'H1', 3: 'B', 4: 'H2', 5: 'C' };

export function listExercises(id: WorkoutId, mode: Mode): ListedExercise[] {
  let list: ListedExercise[] = WORKOUTS[id].exercises.map((e) => ({ ...e, key: e.id, nameKey: `ex.${e.id}` }));
  if (mode === 'short') list = list.filter((e) => e.core).map((e) => ({ ...e, sets: Math.min(e.sets, 3) }));
  if (mode === 'alt') list = list.map((e) => (e.hasAlt ? { ...e, key: `${e.id}_a`, nameKey: `ex.${e.id}.alt` } : e));
  return list;
}

export function normalizeMode(raw: unknown): Mode {
  if (raw === 'curto' || raw === 'short') return 'short';
  if (raw === 'cheia' || raw === 'alt') return 'alt';
  return 'full';
}

export const exerciseName = (e: ListedExercise): string => t(e.nameKey);
export const workoutName = (id: WorkoutId): string => t(`workout.${id}.name`);
export const workoutFocus = (id: WorkoutId): string => t(`workout.${id}.focus`);
```

- [ ] **Step 5: Adicionar as chaves de nomes nos três catálogos**

Acrescentar em `src/i18n/pt-BR.json` (antes do `}` final, com vírgula na linha anterior):
```json
  "workout.A.name": "Treino A",
  "workout.A.focus": "Peito, costas e pernas",
  "workout.B.name": "Treino B",
  "workout.B.focus": "Costas, ombro e posterior",
  "workout.C.name": "Treino C",
  "workout.C.focus": "Pernas e geral",
  "workout.H1.name": "Casa 1",
  "workout.H1.focus": "Costas, glúteos e core",
  "workout.H2.name": "Casa 2",
  "workout.H2.focus": "Pernas, ombros e core",
  "ex.sup": "Supino reto", "ex.sup.alt": "Supino com halteres",
  "ex.rem": "Remada guiada 45°", "ex.rem.alt": "Remada curvada com halteres",
  "ex.agach": "Agachamento livre", "ex.agach.alt": "Leg press 45°",
  "ex.flex": "Cadeira flexora", "ex.flex.alt": "Mesa flexora",
  "ex.elat": "Elevação lateral", "ex.elat.alt": "Elevação lateral no cabo",
  "ex.tpul": "Tríceps pulley", "ex.tpul.alt": "Tríceps testa com halteres",
  "ex.abd": "Abdômen", "ex.abd.alt": "Abdominal na máquina",
  "ex.pux": "Puxada frontal", "ex.pux.alt": "Puxada neutra ou barra assistida",
  "ex.des": "Desenvolvimento na multi", "ex.des.alt": "Desenvolvimento com halteres",
  "ex.stiff": "Stiff", "ex.stiff.alt": "Stiff no Smith",
  "ex.cross": "Crossover alto ou baixo", "ex.cross.alt": "Crucifixo com halteres",
  "ex.ext": "Cadeira extensora", "ex.ext.alt": "Afundo com halteres",
  "ex.rosca": "Rosca direta barra W", "ex.rosca.alt": "Rosca com halteres",
  "ex.pant": "Panturrilha em pé", "ex.pant.alt": "Panturrilha no leg press",
  "ex.cruc": "Crucifixo no crossover ou máquina", "ex.cruc.alt": "Crossover",
  "ex.fran": "Tríceps francês", "ex.fran.alt": "Mergulho no banco",
  "ex.c_rem": "Remada invertida (mesa ou mochila)",
  "ex.c_pon": "Ponte de glúteo",
  "ex.c_fle": "Flexão de braço",
  "ex.c_pra": "Prancha",
  "ex.c_pan": "Panturrilha em degrau",
  "ex.c_bul": "Agachamento búlgaro com mochila (por perna)",
  "ex.c_sti": "Stiff com mochila ou halter",
  "ex.c_ela": "Elevação lateral com garrafas",
  "ex.c_pl": "Prancha lateral (por lado)",
  "ex.c_inf": "Elevação de pernas"
```

Acrescentar em `en.json` as mesmas chaves, com estes valores (na mesma ordem): `Workout A`, `Chest, back and legs`, `Workout B`, `Back, shoulders and hamstrings`, `Workout C`, `Legs and full body`, `Home 1`, `Back, glutes and core`, `Home 2`, `Legs, shoulders and core`, `Bench press` / `Dumbbell bench press`, `Guided row 45°` / `Bent-over dumbbell row`, `Barbell squat` / `45° leg press`, `Seated leg curl` / `Lying leg curl`, `Lateral raise` / `Cable lateral raise`, `Triceps pushdown` / `Dumbbell skull crusher`, `Abs` / `Machine crunch`, `Lat pulldown` / `Neutral-grip pulldown or assisted pull-up`, `Shoulder press (Smith/multi)` / `Dumbbell shoulder press`, `Stiff-leg deadlift` / `Smith machine stiff-leg deadlift`, `High or low cable crossover` / `Dumbbell fly`, `Leg extension` / `Dumbbell lunge`, `W-bar biceps curl` / `Dumbbell curl`, `Standing calf raise` / `Leg press calf raise`, `Cable or machine fly` / `Cable crossover`, `Overhead triceps extension` / `Bench dip`, `Inverted row (table or backpack)`, `Glute bridge`, `Push-up`, `Plank`, `Step calf raise`, `Bulgarian split squat with backpack (per leg)`, `Stiff-leg deadlift with backpack or dumbbell`, `Lateral raise with water bottles`, `Side plank (per side)`, `Leg raise`.

Acrescentar em `es.json` as mesmas chaves com: `Entrenamiento A`, `Pecho, espalda y piernas`, `Entrenamiento B`, `Espalda, hombros e isquiotibiales`, `Entrenamiento C`, `Piernas y cuerpo completo`, `Casa 1`, `Espalda, glúteos y core`, `Casa 2`, `Piernas, hombros y core`, `Press de banca` / `Press de banca con mancuernas`, `Remo guiado 45°` / `Remo inclinado con mancuernas`, `Sentadilla libre con barra` / `Prensa 45°`, `Curl femoral sentado` / `Curl femoral tumbado`, `Elevación lateral` / `Elevación lateral en polea`, `Extensión de tríceps en polea` / `Press francés con mancuernas`, `Abdominales` / `Abdominales en máquina`, `Jalón al pecho` / `Jalón con agarre neutro o dominadas asistidas`, `Press de hombros en multipower` / `Press de hombros con mancuernas`, `Peso muerto rumano` / `Peso muerto rumano en Smith`, `Cruce de poleas alto o bajo` / `Aperturas con mancuernas`, `Extensión de cuádriceps` / `Zancada con mancuernas`, `Curl de bíceps con barra W` / `Curl con mancuernas`, `Elevación de talones de pie` / `Elevación de talones en prensa`, `Aperturas en polea o máquina` / `Cruce de poleas`, `Press francés` / `Fondos en banco`, `Remo invertido (mesa o mochila)`, `Puente de glúteos`, `Flexiones`, `Plancha`, `Elevación de talones en escalón`, `Sentadilla búlgara con mochila (por pierna)`, `Peso muerto rumano con mochila o mancuerna`, `Elevación lateral con botellas`, `Plancha lateral (por lado)`, `Elevación de piernas`.

(Os acentos e os símbolos acima só podem aparecer nos arquivos JSON; o teste de "sem português fixo" ignora `src/i18n/`.)

- [ ] **Step 6: Rodar e ver passar**

Run: `npx vitest run`
Expected: PASS em `workouts.test.ts`, `i18n.test.ts` (paridade das chaves nos três idiomas) e `lib.test.ts`.

- [ ] **Step 7: Commit**

```bash
git add src/domain src/i18n tests/unit/workouts.test.ts && git commit -m "feat: catálogo de treinos tipado com nomes traduzidos"
```

---

### Task 5: Camada de dados local e backup

**Files:**
- Create: `src/store/days.ts`
- Test: `tests/unit/store.test.ts`

**Interfaces:**
- Consumes: `Days`, `DayRecord`, `SetLog`, `Mode`, `WorkoutId` de `src/domain/types`; `normalizeMode`, `WEEKDAY_WORKOUT` de `src/domain/workouts`; `IsoDate`, `isIsoDate`, `weekdayOf` de `src/lib/dates`.
- Produces (todas em `src/store/days.ts`):
```ts
export const STORAGE_KEY = 'treino-roxo';
export function loadDays(): Days;                                   // lê e normaliza do localStorage
export function saveDays(days: Days): boolean;                      // false se o navegador não grava
export function normalizeDay(raw: unknown): DayRecord | null;
export function workoutFor(days: Days, date: IsoDate): WorkoutId | null;
export function dayRecord(days: Days, date: IsoDate): DayRecord;
export function setsOf(days: Days, date: IsoDate, key: string): SetLog[];
export function doneCount(days: Days, date: IsoDate, key: string): number;
export function lastSets(days: Days, key: string, before: IsoDate): { date: IsoDate; sets: SetLog[] } | null;
export function updateDay(days: Days, date: IsoDate, fn: (d: DayRecord) => void): Days; // devolve cópia
export function buildBackup(days: Days, now?: Date): string;       // JSON do backup
export function parseBackup(text: string): Days;                    // lança Error('invalid-backup')
export function mergeDays(base: Days, incoming: Days): Days;       // incoming sobrescreve por dia
```

- [ ] **Step 1: Escrever o teste que falha**

`tests/unit/store.test.ts`:
```ts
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
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/unit/store.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `src/store/days.ts`**

```ts
import type { DayRecord, Days, SetLog, WorkoutId } from '../domain/types';
import { WEEKDAY_WORKOUT, normalizeMode } from '../domain/workouts';
import { isIsoDate, weekdayOf, type IsoDate } from '../lib/dates';

export const STORAGE_KEY = 'treino-roxo';

export function normalizeDay(raw: unknown): DayRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = { ...(raw as DayRecord) };
  if ('mode' in d) d.mode = normalizeMode(d.mode);
  return d;
}

function normalizeAll(raw: unknown): Days {
  const out: Days = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!isIsoDate(k)) continue;
    const day = normalizeDay(v);
    if (day) out[k] = day;
  }
  return out;
}

export function loadDays(): Days {
  try {
    const j = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    return normalizeAll(j?.days);
  } catch {
    return {};
  }
}

export function saveDays(days: Days): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ days }));
    return true;
  } catch {
    return false;
  }
}

export const dayRecord = (days: Days, date: IsoDate): DayRecord => days[date] ?? {};

export function workoutFor(days: Days, date: IsoDate): WorkoutId | null {
  return dayRecord(days, date).wid ?? WEEKDAY_WORKOUT[weekdayOf(date)] ?? null;
}

export const setsOf = (days: Days, date: IsoDate, key: string): SetLog[] =>
  dayRecord(days, date).sets?.[key] ?? [];

export const doneCount = (days: Days, date: IsoDate, key: string): number =>
  setsOf(days, date, key).filter((s) => s && s.ok).length;

export function lastSets(days: Days, key: string, before: IsoDate): { date: IsoDate; sets: SetLog[] } | null {
  const dates = Object.keys(days)
    .filter((d) => d < before && setsOf(days, d, key).some((s) => s && s.ok))
    .sort();
  if (!dates.length) return null;
  const date = dates[dates.length - 1];
  return { date, sets: setsOf(days, date, key) };
}

export function updateDay(days: Days, date: IsoDate, fn: (d: DayRecord) => void): Days {
  const copy: DayRecord = JSON.parse(JSON.stringify(dayRecord(days, date)));
  fn(copy);
  return { ...days, [date]: copy };
}

export function buildBackup(days: Days, now: Date = new Date()): string {
  return JSON.stringify({ app: 'treino-roxo', v: 1, days, at: now.toISOString() }, null, 1);
}

export function parseBackup(text: string): Days {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('invalid-backup');
  }
  const o = j as { app?: unknown; days?: unknown } | null;
  if (!o || o.app !== 'treino-roxo' || typeof o.days !== 'object' || o.days === null) {
    throw new Error('invalid-backup');
  }
  return normalizeAll(o.days);
}

export const mergeDays = (base: Days, incoming: Days): Days => ({ ...base, ...incoming });
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run`
Expected: PASS em todos os arquivos de teste.

- [ ] **Step 5: Commit**

```bash
git add src/store tests/unit/store.test.ts && git commit -m "feat: camada de dados local compatível com o formato atual e backup"
```

---

### Task 6: Portar as telas e o cronômetro (comportamento idêntico ao atual)

Esta tarefa move o código do app atual para os módulos novos. O comportamento de referência é `docs/legacy/treino-roxo-src.html`; o aceite é o teste de ponta a ponta no fim da tarefa mais o teste de "sem português fixo".

**Files:**
- Create: `src/state.ts`, `src/app.ts`, `src/handlers.ts`, `src/features/treino/view.ts`, `src/features/treino/progress.ts`, `src/features/evolucao/view.ts`, `src/features/plano/view.ts`, `src/ui/timer.ts`, `src/ui/toast.ts`
- Modify: `src/main.ts`, `src/i18n/*.json`
- Test: `tests/e2e/app.spec.ts`, `playwright.config.ts`

**Interfaces:**
- Consumes: tudo das Tasks 2 a 5.
- Produces:
```ts
// src/state.ts
import type { Days } from './domain/types';
import type { IsoDate } from './lib/dates';
export interface AppState {
  openEx: string | null;
  curSet: Record<string, number>;
  draft: Record<string, { kg: number | null; r: number | null }>;
  sig: string;
  days: Days;
  date: IsoDate;
  tab: 'treino' | 'evol' | 'plano';
  ready: boolean;
  msg: string;
  editPeso: boolean;
}
export const S: AppState;                         // estado único da tela
// src/app.ts
export function render(): void;                   // desenha a aba atual, o menu e restaura a rolagem
// src/ui/toast.ts
export function toast(text: string): void;
// src/ui/timer.ts
export function startTimer(seconds: number): void;
export function addTimer(seconds: number): void;
export function stopTimer(): void;
export function initTimer(): void;                // liga visibilitychange e wake lock
// src/handlers.ts
export function bindHandlers(): void;             // click, input e change delegados no document
```

Regras de transformação (valem para todos os passos abaixo):
1. Copiar a função do arquivo legado e trocar `S`, `day()`, `sets()`, `okN()`, `lastSets()`, `wid()`, `setDay()` pelas funções de `src/store/days.ts` (`dayRecord(S.days, d)`, `setsOf(S.days, d, k)`, `doneCount(...)`, `lastSets(S.days, k, d)`, `workoutFor(S.days, d)`) e `S.days = updateDay(S.days, date, fn); persist()` para gravar, onde `persist()` chama `saveDays(S.days)` e mostra a mensagem `common.storageError` se devolver `false`.
2. Trocar `W[w].n` por `workoutName(w)`, `W[w].foco` por `workoutFocus(w)`, `e.n` por `exerciseName(e)`, `W[w].casa` por `WORKOUTS[w].location === 'home'`, `e.s/e.lo/e.hi` por `e.sets/e.repMin/e.repMax`, `e.rest` continua sendo o texto de descanso (por exemplo '2–3 min'), `restSec(e.rest)` por `e.restS`, os modos `"curto"/"cheia"/""` por `'short'/'alt'/'full'`.
3. Trocar cada texto visível em português por `t('<chave>')`, usando chaves planas por tela (`treino.*`, `evol.*`, `plano.*`, `common.*`). Para cada chave nova, escrever o valor nos **três** catálogos. Nomes de dias da semana e meses vêm de `Intl.DateTimeFormat(getLocale(), { weekday: 'short' })`, não de listas fixas (o legado usa a lista `DN`, linha 95). Números vêm de `formatNum(v, getLocale(), digits)` (o legado usa `fmt`, linha 103). Datas curtas `DD/MM` do legado (`br`, linha 99) viram `new Intl.DateTimeFormat(getLocale(), { day: '2-digit', month: '2-digit' }).format(fromIso(d))`.
4. Texto com marcação (`<b>`, `<span class="mut">`) fica no código; só as frases vão para o catálogo, com `{parâmetros}`.
5. Todos os `id`, `class` e `data-a` do HTML permanecem iguais (o CSS e os testes dependem deles).

- [ ] **Step 1: Escrever o teste de ponta a ponta que falha**

`playwright.config.ts`:
```ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  use: { baseURL: 'http://localhost:4173', viewport: { width: 390, height: 844 } },
  webServer: { command: 'npm run build && npm run preview -- --port 4173', port: 4173, reuseExistingServer: true },
});
```

`tests/e2e/app.spec.ts`:
```ts
import { test, expect, type Page } from '@playwright/test';

test.use({ locale: 'pt-BR' });

async function open(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00')); // Monday: Workout A
  await page.goto('/overload/');
}

test('logs a set, shows progress, and switches language', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);

  await expect(page.getByText('Treino A').first()).toBeVisible();
  await page.locator('#in-kg').fill('60');
  await page.locator('#in-r').fill('8');
  await page.locator('[data-a=ok]').click();
  await expect(page.locator('#ttot')).toHaveText('1 de 21');

  const stored = await page.evaluate(() => localStorage.getItem('treino-roxo'));
  expect(stored).toContain('"kg":60');

  await page.locator('[data-a=tab][data-t=plano]').click();
  await page.locator('#lang').selectOption('en');
  await expect(page.locator('[data-a=tab][data-t=treino]')).toContainText('Workout');
  await page.locator('[data-a=tab][data-t=treino]').click();
  await expect(page.locator('#ttot')).toHaveText('1 of 21');

  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toContainText('Workout');
  expect(errors).toEqual([]);
});

test('records the morning weight and shows it on the progress tab', async ({ page }) => {
  await open(page);
  await page.locator('#peso').fill('99.4');
  await page.locator('[data-a=savepeso]').click();
  await page.locator('[data-a=tab][data-t=evol]').click();
  await expect(page.getByText('99,4').first()).toBeVisible();
});

test('has no horizontal scroll on any tab', async ({ page }) => {
  await open(page);
  for (const tab of ['treino', 'evol', 'plano']) {
    await page.locator(`[data-a=tab][data-t=${tab}]`).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow, tab).toBe(false);
  }
});
```

O Treino A completo tem 4+4+3+3+3+2+2 = 21 séries.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx playwright install chromium && npx playwright test`
Expected: FAIL (app ainda não portado).

- [ ] **Step 3: Portar estado, toast e cronômetro**

- `src/state.ts`: criar `S` com os valores iniciais da linha 120 (`openEx: null, curSet: {}, draft: {}, sig: '', days: {}, date: toIso(new Date()), tab: 'treino', ready: false, msg: '', editPeso: false`).
- `src/ui/toast.ts`: mover `toast` (linha 214), com o deslocamento quando o cronômetro está visível.
- `src/ui/timer.ts`: mover as linhas 213 e 215–222 (`restEnd`, `tick`, `lock`, `unlockAudio`, `beep`, `drawTimer`, `startTimer`, `keepAwake` e o `visibilitychange`). Exportar `startTimer`, `addTimer(seconds)` (o `+30 s` do legado), `stopTimer()` (o `Pular`) e `initTimer()`. O texto do cronômetro (`Descanso`, `+30 s`, `Pular`, `Próxima série`) vem de `timer.rest`, `timer.add30`, `timer.skip`, `timer.next`; `initTimer()` preenche `#tlabel`, `#tadd`, `#tstop`.

- [ ] **Step 4: Portar a tela Treino**

Criar `src/features/treino/view.ts` com as funções das linhas 152–192 (`curKey`, `curSetIdx`, `vals`, `weekBar`, `pesoCard`, `lastPeso`, `tip`, `vTreino`, `summary`) e `src/features/treino/progress.ts` com as linhas 223–225 (`progress`). Exportar `vTreino(): string` e `progress(): void`. A barra de progresso mostra `t('common.of', { done, total })`.

- [ ] **Step 5: Portar a tela Evolução**

Criar `src/features/evolucao/view.ts` com as linhas 193–205 (`series`, `avg`, `chart`, `vEvol`). Exportar `vEvol(): string`. As etiquetas do eixo e as legendas do gráfico usam `t('evol.*')` e `formatNum`.

- [ ] **Step 6: Portar a tela Plano e o seletor de idioma**

Criar `src/features/plano/view.ts` com `vPlano()` (linhas 206–207). Acrescentar no início do Plano um cartão novo de idioma:
```ts
export function langCard(): string {
  const options = LOCALES.map(
    (l) => `<option value="${l}"${l === getLocale() ? ' selected' : ''}>${esc(t(`lang.${l}`))}</option>`,
  ).join('');
  return `<section class="card"><h2>${esc(t('lang.label'))}</h2><select id="lang" aria-label="${esc(t('lang.label'))}">${options}</select></section>`;
}
```
O backup (Exportar, Importar, Sair) continua na tela Plano: `vBackup()` (linha 207) com `buildBackup`/`parseBackup`/`mergeDays` da Task 5 (substitui `doExport` e o `change` do `#imp`, linhas 289–294). A exportação usa `navigator.share` com arquivo quando disponível; senão baixa `treino-backup-AAAA-MM-DD.json`.

- [ ] **Step 7: Portar `render`, manipuladores e inicialização**

- `src/app.ts`: linhas 208–212 (`ICON`, `TABS`, `render`), com os rótulos do menu em `t('tab.treino')`, `t('tab.evol')`, `t('tab.plano')`. Exportar `render`.
- `src/handlers.ts`: linhas 226–253 (cliques por `data-a`, entradas, `change`), mais o `change` do `#lang`: `setLocale(value as Locale); initTimer(); render();`. Exportar `bindHandlers`.
- `src/main.ts`: substituir o provisório por: importar fonte e CSS, `initLocale()`, `S.days = loadDays()`, `S.ready = true`, `initTimer()`, `bindHandlers()`, `render()`. Não portar o ramo `claude.use` nem a variável `STANDALONE` (o app é sempre o PWA local).

- [ ] **Step 8: Completar os catálogos e rodar tudo**

Run: `npx vitest run && npx tsc --noEmit && npx playwright test`
Expected: tudo passa. Se `i18n.test.ts` listar linhas com acento em `src/`, trocar cada uma por `t('chave')` e adicionar a chave nos três catálogos; repetir até zerar.

- [ ] **Step 9: Conferir à mão a paridade visual**

Run: `npm run build && npm run preview -- --port 4173` e abrir `http://localhost:4173/overload/` em 390 px de largura. Conferir, comparando com o app publicado: faixa da semana, cartão do peso da manhã, painel da série com − e +, cronômetro no topo, aba Evolução, aba Plano. Anexar uma captura de cada aba ao commit descrevendo qualquer diferença encontrada.

- [ ] **Step 10: Commit**

```bash
git add -A && git commit -m "feat: telas Treino, Evolução e Plano portadas, com idioma selecionável"
```

---

### Task 7: Bloqueio local por senha

**Files:**
- Create: `src/features/auth-local/lock.ts`
- Modify: `src/main.ts`, `src/features/plano/view.ts` (botão Sair), `src/handlers.ts` (`logout`), `src/i18n/*.json`
- Test: `tests/unit/lock.test.ts`, acrescentar ao `tests/e2e/app.spec.ts`

**Interfaces:**
- Consumes: `t`, `esc`.
- Produces (`src/features/auth-local/lock.ts`):
```ts
export interface StoredAuth { u: string; s: string; h: string }
export function getAuth(): StoredAuth | null;
export function isUnlocked(): boolean;                    // sessionStorage["tr-auth"] === "1"
export function lockSession(): void;
export async function createAuth(user: string, password: string): Promise<void>;
export async function verifyAuth(user: string, password: string): Promise<boolean>;
export function resetAll(): void;                         // apaga treino-auth, treino-roxo e treino-lastbackup
export function showLogin(onUnlock: () => void): void;    // desenha a tela de login/cadastro
```
- Regras de comportamento (iguais ao legado, linhas 254–288): usuário com pelo menos 2 caracteres; senha com pelo menos 6; comparação de usuário sem diferenciar maiúsculas; PBKDF2 SHA-256 com 150000 iterações e sal de 16 bytes; 5 erros seguidos bloqueiam por 30 segundos; "Esqueci a senha" apaga os registros e o acesso após confirmação.

- [ ] **Step 1: Escrever o teste que falha**

`tests/unit/lock.test.ts`:
```ts
// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
Object.assign(globalThis, { localStorage: store, sessionStorage: { ...store, clear: () => mem.clear() } });

const lock = await import('../../src/features/auth-local/lock');

beforeEach(() => mem.clear());

describe('local lock', () => {
  it('creates credentials without storing the password', async () => {
    await lock.createAuth('Charles', 'abc123');
    const raw = mem.get('treino-auth') as string;
    expect(raw).not.toContain('abc123');
    expect(lock.getAuth()?.u).toBe('Charles');
  });
  it('verifies user (case-insensitive) and password', async () => {
    await lock.createAuth('Charles', 'abc123');
    expect(await lock.verifyAuth('charles', 'abc123')).toBe(true);
    expect(await lock.verifyAuth('charles', 'wrong')).toBe(false);
    expect(await lock.verifyAuth('other', 'abc123')).toBe(false);
  });
  it('uses a different salt for each account', async () => {
    await lock.createAuth('a1', 'abc123');
    const first = lock.getAuth()?.s;
    await lock.createAuth('a1', 'abc123');
    expect(lock.getAuth()?.s).not.toBe(first);
  });
  it('resets credentials and local data', async () => {
    await lock.createAuth('Charles', 'abc123');
    mem.set('treino-roxo', '{"days":{}}');
    lock.resetAll();
    expect(lock.getAuth()).toBeNull();
    expect(mem.has('treino-roxo')).toBe(false);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/unit/lock.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar as funções de dados do `lock.ts`**

```ts
const AK = 'treino-auth';

export interface StoredAuth { u: string; s: string; h: string }

export function getAuth(): StoredAuth | null {
  try {
    return JSON.parse(localStorage.getItem(AK) ?? 'null') as StoredAuth | null;
  } catch {
    return null;
  }
}

export const isUnlocked = (): boolean => {
  try {
    return sessionStorage.getItem('tr-auth') === '1';
  } catch {
    return false;
  }
};

export const lockSession = (): void => {
  try {
    sessionStorage.removeItem('tr-auth');
  } catch {
    /* nothing to clear */
  }
};

const b64 = (a: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(a)));

async function hashPw(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256);
  return b64(bits);
}

export async function createAuth(user: string, password: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const auth: StoredAuth = { u: user.trim(), s: b64(salt), h: await hashPw(password, salt) };
  localStorage.setItem(AK, JSON.stringify(auth));
}

export async function verifyAuth(user: string, password: string): Promise<boolean> {
  const a = getAuth();
  if (!a || user.trim().toLowerCase() !== a.u.toLowerCase()) return false;
  const salt = Uint8Array.from(atob(a.s), (c) => c.charCodeAt(0));
  return (await hashPw(password, salt)) === a.h;
}

export function resetAll(): void {
  for (const k of [AK, 'treino-roxo', 'treino-lastbackup']) localStorage.removeItem(k);
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/unit/lock.test.ts`
Expected: PASS.

- [ ] **Step 5: Portar a tela de login**

Acrescentar `showLogin(onUnlock)` em `lock.ts`, movendo as linhas 255 e 259–288 do legado (`LOGO` e a função `showLogin`), com estas trocas: usar `createAuth`/`verifyAuth`/`resetAll`/`isUnlocked` acima; marcar a sessão com `sessionStorage.setItem('tr-auth', '1')` ao entrar; todos os textos viram chaves `login.*` (`login.title.new`, `login.subtitle.new`, `login.subtitle.in`, `login.user`, `login.password`, `login.repeat`, `login.create`, `login.enter`, `login.forgot`, `login.reset.title`, `login.reset.text`, `login.reset.confirm`, `login.reset.cancel`, `login.err.userShort`, `login.err.passShort`, `login.err.mismatch`, `login.err.wrong`, `login.err.wait`, `login.err.crypto`, `login.err.storage`) nos três catálogos; manter os `id` `lf`, `lu`, `lp`, `lp2`, `lx`, `lr`, `lc`.

- [ ] **Step 6: Ligar o bloqueio na inicialização e o botão Sair**

Em `src/main.ts`, trocar a sequência final por: se `isUnlocked()` iniciar o app; senão `showLogin(startApp)`, em que `startApp()` faz `S.days = loadDays(); S.ready = true; initTimer(); bindHandlers(); render();`. No `vBackup()` manter o botão `data-a="logout"`; em `handlers.ts`, `logout` chama `lockSession(); location.reload();`.

- [ ] **Step 7: Acrescentar o teste de ponta a ponta do login**

Em `tests/e2e/app.spec.ts`, ajustar a função `open` para criar o acesso na primeira abertura e entrar nas seguintes:
```ts
async function open(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00'));
  await page.goto('/overload/');
  if (await page.locator('#lf').count()) {
    await page.fill('#lu', 'charles');
    await page.fill('#lp', 'abc123');
    if (await page.locator('#lp2').count()) await page.fill('#lp2', 'abc123');
    await page.locator('#lf button[type=submit]').click();
  }
}

test('login: wrong password is rejected and the right one opens the app', async ({ page }) => {
  await open(page); // creates the access
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.fill('#lu', 'charles');
  await page.fill('#lp', 'errada');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('.err')).toBeVisible();
  await page.fill('#lp', 'abc123');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('#login')).toHaveCount(0);
});
```

- [ ] **Step 8: Rodar tudo**

Run: `npx vitest run && npx tsc --noEmit && npx playwright test`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add -A && git commit -m "feat: bloqueio local por senha com textos traduzidos"
```

---

### Task 8: PWA offline

**Files:**
- Modify: `vite.config.ts`
- Test: `tests/e2e/offline.spec.ts`

**Interfaces:**
- Consumes: ícones em `public/`.
- Produces: `manifest.webmanifest` e service worker gerados no build, com pré-cache de todos os arquivos.

- [ ] **Step 1: Escrever o teste que falha**

`tests/e2e/offline.spec.ts`:
```ts
import { test, expect } from '@playwright/test';

test('opens offline after the first visit and keeps the data', async ({ page, context }) => {
  await page.goto('/overload/');
  await page.fill('#lu', 'charles');
  await page.fill('#lp', 'abc123');
  await page.fill('#lp2', 'abc123');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('#login')).toHaveCount(0);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // the service worker takes control
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();

  const manifest = await page.evaluate(() => (document.querySelector('link[rel=manifest]') as HTMLLinkElement).href);
  expect(manifest).toContain('/overload/');
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx playwright test tests/e2e/offline.spec.ts`
Expected: FAIL (sem service worker nem manifesto).

- [ ] **Step 3: Configurar o plugin PWA em `vite.config.ts`**

```ts
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/overload/',
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-180.png'],
      manifest: {
        name: 'Overload',
        short_name: 'Overload',
        start_url: '/overload/',
        scope: '/overload/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#1d1745',
        theme_color: '#1d1745',
        lang: 'pt-BR',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,png,woff2,webmanifest}'], navigateFallback: '/overload/index.html' },
    }),
  ],
  test: { environment: 'jsdom', include: ['tests/unit/**/*.test.ts'] },
});
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx playwright test`
Expected: PASS (todos os testes de ponta a ponta, incluindo o offline).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat: service worker e manifesto com uso offline"
```

---

### Task 9: Paridade, revisão e troca da publicação

**Files:**
- Create: `docs/superpowers/plans/stage1-parity-checklist.md`
- Modify: `README.md`

- [ ] **Step 1: Conferir a lista de paridade**

Criar `docs/superpowers/plans/stage1-parity-checklist.md` com esta lista e marcar cada item após testar no build local (`npm run build && npm run preview`), comparando com o app publicado na `main`:
- [ ] Semana na faixa superior com o dia atual marcado
- [ ] Peso da manhã: salvar e editar
- [ ] Modos Completo, Curto e Academia cheia no treino de academia
- [ ] Painel da série com − e +, valores sugeridos da última série
- [ ] Marcar e desmarcar série; exercício concluído fecha e o próximo abre
- [ ] Cronômetro de descanso no topo, +30 s e Pular, bipe no fim
- [ ] Concluir treino mostra volume e recordes; Reabrir funciona
- [ ] Evolução: média de 7 dias, gráfico do peso, cargas por exercício
- [ ] Plano: tabelas de A, B, C, Casa 1 e Casa 2 e a progressão
- [ ] Backup: exportar, importar (mesclando) e sair
- [ ] Bloqueio por senha: criar, entrar, errar a senha, esqueci a senha
- [ ] Idioma: trocar entre pt-BR, en e es e conferir que nenhum texto fica em português fora do pt-BR
- [ ] Abre offline depois da primeira visita
- [ ] **Registros antigos:** importar um backup gerado pelo app atual e confirmar que os dados aparecem

- [ ] **Step 2: Revisão de tradução**

Pedir a uma pessoa fluente (ou revisar com o Charles) os textos `en.json` e `es.json`, em especial os nomes dos exercícios, antes de divulgar fora do Brasil.

- [ ] **Step 3: Atualizar o README**

Descrever: o que é o Overload, `npm run dev`, `npm test`, `npm run test:e2e`, `npm run build`, a estrutura de pastas e como adicionar um idioma (novo arquivo em `src/i18n/`, entrada em `LOCALES` e em `lang.*`).

- [ ] **Step 4: Trocar a publicação para o GitHub Actions (ação do Charles)**

No GitHub: Settings → Pages → Source: **GitHub Actions**. Depois, fazer o merge da branch `vite-migration` na `main` (pull request) e conferir que o fluxo "Deploy to GitHub Pages" fica verde e que `https://charleshgps.github.io/overload/` abre o app novo. Antes do merge, o app atual continua no ar.

- [ ] **Step 5: Marcar a versão**

```bash
git tag v0.2.0-base && git push origin v0.2.0-base
```

---

## Roteiro das etapas seguintes (cada uma terá seu próprio plano)

- **Etapa 2: conta e sincronização.** Criar o projeto Supabase (São Paulo), migrações SQL das tabelas da seção 4 do spec, regras de acesso por usuário e testes de isolamento entre dois usuários, login com e-mail e Google, SMTP próprio, captcha, banco local IndexedDB e fila de sincronização com cursor `server_updated_at`, importação dos dados do aparelho para a conta, exclusão de conta, backup semanal por GitHub Actions. O bloqueio local da Task 7 é substituído pelo login real.
- **Etapa 3: editor de treinos.** Treinos e exercícios como dados (`workouts`, `workout_exercises`, `exercises`), treinos iniciais copiados para cada usuário novo, telas de criar, editar, reordenar e arquivar, tabelas de tradução do catálogo.
- **Etapa 4: nutrição.** Documento de dados próprio, depois alimentos, receitas, metas, cardápio semanal e registro de refeições; catálogo de alimentos por país.
- **Etapa 5: lançamento.** Política de privacidade e termos nos três idiomas, revisão jurídica, exportar e excluir conta, beta fechado, abertura pública.
