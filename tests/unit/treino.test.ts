import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import starter from '../fixtures/starter.json';
import { openLocalDb, type LocalDb } from '../../src/db/local';
import type { AnyRow, TableName } from '../../src/db/rows';
import type { Listed } from '../../src/domain/types';
import { vTreino } from '../../src/features/treino/view';
import { setLocale } from '../../src/i18n';
import { S } from '../../src/state';
import { finishSession, listExercises, loadStore, logSet, setMode, workoutFor } from '../../src/store/data';
import { formatRest } from '../../src/ui/format';

const U = '00000000-0000-4000-8000-0000000000e2';
const TODAY = '2026-12-07'; // Monday: Workout A
const PREV = '2026-11-30'; // previous Monday
let n = 0;

type Sets = Record<string, [number, number][]>; // slug -> [kg, reps] of done sets

const listed = (date: string, slug: string, mode: 'full' | 'alt' = 'full'): Listed =>
  listExercises(workoutFor(date)!, mode).find((l) => l.we.id === base(date, slug).we.id)!;
const base = (date: string, slug: string): Listed =>
  listExercises(workoutFor(date)!, 'full').find((l) => l.exercise.slug === slug)!;
const key = (slug: string): string => listed(TODAY, slug).key;

/** Logs done sets on a day (and finishes it when `fin`). */
async function day(date: string, sets: Sets, fin = false): Promise<void> {
  for (const [slug, list] of Object.entries(sets)) {
    const l = listed(date, slug);
    for (const [i, [kg, reps]] of list.entries()) await logSet(date, l, i, kg, reps);
  }
  if (fin) await finishSession(date);
}

/** Renders the Treino screen; `pick` runs after a first render, like a tap on an already open screen. */
function show(pick?: () => void): HTMLElement {
  S.date = TODAY;
  if (pick) {
    vTreino();
    pick();
  }
  const box = document.createElement('div');
  box.innerHTML = vTreino();
  return box;
}

const input = (box: HTMLElement, id: string): string => (box.querySelector(`#${id}`) as HTMLInputElement).value;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${TODAY}T09:00:00`));
  setLocale('pt-BR');
  S.sig = '';
  S.openEx = null;
  S.curSet = {};
  S.draft = {};
  S.editPeso = false;
  const db: LocalDb = await openLocalDb(`treino-${++n}-${Math.random()}`);
  for (const [table, rows] of Object.entries(starter) as [TableName, AnyRow[]][]) {
    await db.put(table, rows);
    await db.markClean(table, rows);
  }
  await loadStore(db, U);
});
afterEach(() => {
  vi.useRealTimers();
  setLocale('pt-BR');
});

describe('suggested values', () => {
  it('first set repeats the same set of the last session', async () => {
    await day(PREV, { sup: [[60, 10], [62.5, 8]] });
    const box = show();
    expect(input(box, 'in-kg')).toBe('60');
    expect(input(box, 'in-r')).toBe('10');
  });
  it('next set repeats the set just done today', async () => {
    await day(PREV, { sup: [[60, 10], [62.5, 8]] });
    await day(TODAY, { sup: [[65, 7]] });
    const box = show();
    expect(input(box, 'in-kg')).toBe('65');
    expect(input(box, 'in-r')).toBe('7');
  });
  it('beyond the last session it repeats its last set', async () => {
    await day(PREV, { sup: [[60, 10], [62.5, 8]] });
    const box = show(() => {
      S.curSet = { [key('sup')]: 3 };
    });
    expect(input(box, 'in-kg')).toBe('62.5');
  });
  it('is empty the first time', () => {
    const box = show();
    expect(input(box, 'in-kg')).toBe('');
    expect(box.textContent).toContain('Primeira vez');
  });
});

describe('progression tip', () => {
  it('suggests 2–5% when every set reached the top of the range', async () => {
    await day(PREV, { sup: [[60, 10], [60, 10], [60, 10], [60, 10]] });
    const box = show();
    expect(box.querySelector('.tip')?.textContent).toContain('suba 2–5%');
  });
  it('suggests 5–10% for legs', async () => {
    await day(PREV, { agach: [[80, 10], [80, 10], [80, 10]] });
    const box = show(() => {
      S.openEx = key('agach');
    });
    expect(box.querySelector('.tip')?.textContent).toContain('suba 5–10%');
  });
  it('asks for more reps when any set fell short', async () => {
    await day(PREV, { sup: [[60, 10], [60, 10], [60, 9], [60, 10]] });
    const box = show();
    expect(box.querySelector('.tip')?.textContent).toContain('Repita a carga');
  });
});

describe('current set', () => {
  it('opens the first set not done yet', async () => {
    await day(TODAY, { sup: [[60, 8], [60, 8]] });
    const box = show();
    expect(box.querySelector('.pl')?.textContent).toBe('Série 3 de 4');
  });
  it('honours a set picked by the user', async () => {
    await day(TODAY, { sup: [[60, 8], [60, 8]] });
    const box = show(() => {
      S.curSet = { [key('sup')]: 0 };
    });
    expect(box.querySelector('.pl')?.textContent).toBe('Série 1 de 4');
    expect(box.querySelector('[data-a=ok]')?.textContent).toBe('Salvar alterações');
  });
});

describe('finished workout summary', () => {
  it('shows volume, change against the last same workout and load records', async () => {
    await day(PREV, { sup: [[50, 10], [50, 10]] }, true);
    await day(TODAY, { sup: [[60, 10], [60, 10]] }, true);
    const box = show();
    const text = box.textContent ?? '';
    expect(text).toContain('2 de 21 séries, 1.200 kg de volume.');
    expect(text).toContain('Volume +20% sobre o treino anterior.');
    expect(text).toContain('Recordes de carga: Supino reto: 60 kg.');
  });
});

describe('markup', () => {
  it('keys cards by Listed.key and lists the workouts by id', () => {
    const box = show();
    const sup = listed(TODAY, 'sup');
    expect(box.querySelector(`[data-a=open][data-k="${sup.key}"]`)).not.toBeNull();
    expect(box.querySelector(`[id="ex-${sup.key}"]`)).not.toBeNull();
    const ids = [...box.querySelectorAll<HTMLElement>('[data-a=wid]')].map((b) => b.dataset.w);
    expect(ids).toEqual(
      [...(starter.workouts as { id: string; position: number }[])].sort((a, b) => a.position - b.position).map((w) => w.id),
    );
    expect(box.querySelector('h1')?.textContent).toBe('Treino A');
  });
  it('shows the rest from seconds in the scheme', () => {
    const box = show();
    expect(box.querySelector('[data-a=ok]')).not.toBeNull();
    expect(box.querySelector('.xr.open p.mut')?.textContent).toBe('4 séries de 6–10 · descanso 2,5 min');
  });
  it('keeps the legs tip on the substitute of a leg exercise', async () => {
    const alt = listed(PREV, 'agach', 'alt');
    for (let i = 0; i < 3; i++) await logSet(PREV, alt, i, 80, 10);
    await setMode(TODAY, 'alt');
    const box = show(() => {
      S.openEx = listed(TODAY, 'agach', 'alt').key;
    });
    expect(box.querySelector('.tip')?.textContent).toContain('suba 5–10%');
  });
  it('renders the rest day when the store has no workouts', async () => {
    await loadStore(await openLocalDb(`empty-${++n}`), '');
    const box = show();
    expect(box.textContent).toContain('Dia sem treino');
  });
});

describe('formatRest', () => {
  it('rest label from seconds', () => {
    expect(formatRest(150)).toBe('2,5 min');
    expect(formatRest(90)).toBe('90 s');
    expect(formatRest(120)).toBe('2 min');
    setLocale('en');
    expect(formatRest(150)).toBe('2.5 min');
    setLocale('es');
    expect(formatRest(150)).toBe('2,5 min');
  });
});
