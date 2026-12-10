import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Days } from '../../src/domain/types';
import { vTreino } from '../../src/features/treino/view';
import { setLocale } from '../../src/i18n';
import { S } from '../../src/state';

const TODAY = '2026-12-07'; // Monday: Workout A
const PREV = '2026-11-30'; // previous Monday

/** Renders the Treino screen; `pick` runs after a first render, like a tap on an already open screen. */
function show(days: Days, pick?: () => void): HTMLElement {
  S.days = days;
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
const ok = (kg: number, r: number) => ({ kg, r, ok: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(`${TODAY}T09:00:00`));
  setLocale('pt-BR');
  S.sig = '';
  S.openEx = null;
  S.curSet = {};
  S.draft = {};
  S.editPeso = false;
});
afterEach(() => vi.useRealTimers());

describe('suggested values', () => {
  it('first set repeats the same set of the last session', () => {
    const box = show({ [PREV]: { sets: { sup: [ok(60, 10), ok(62.5, 8)] } } });
    expect(input(box, 'in-kg')).toBe('60');
    expect(input(box, 'in-r')).toBe('10');
  });
  it('next set repeats the set just done today', () => {
    const box = show({ [PREV]: { sets: { sup: [ok(60, 10), ok(62.5, 8)] } }, [TODAY]: { sets: { sup: [ok(65, 7)] } } });
    expect(input(box, 'in-kg')).toBe('65');
    expect(input(box, 'in-r')).toBe('7');
  });
  it('beyond the last session it repeats its last set', () => {
    const box = show({ [PREV]: { sets: { sup: [ok(60, 10), ok(62.5, 8)] } } }, () => {
      S.curSet = { sup: 3 };
    });
    expect(input(box, 'in-kg')).toBe('62.5');
  });
  it('is empty the first time', () => {
    const box = show({});
    expect(input(box, 'in-kg')).toBe('');
    expect(box.textContent).toContain('Primeira vez');
  });
});

describe('progression tip', () => {
  it('suggests 2–5% when every set reached the top of the range', () => {
    const box = show({ [PREV]: { sets: { sup: [ok(60, 10), ok(60, 10), ok(60, 10), ok(60, 10)] } } });
    expect(box.querySelector('.tip')?.textContent).toContain('suba 2–5%');
  });
  it('suggests 5–10% for legs', () => {
    const box = show({ [PREV]: { sets: { agach: [ok(80, 10), ok(80, 10), ok(80, 10)] } } }, () => {
      S.openEx = 'agach';
    });
    expect(box.querySelector('.tip')?.textContent).toContain('suba 5–10%');
  });
  it('asks for more reps when any set fell short', () => {
    const box = show({ [PREV]: { sets: { sup: [ok(60, 10), ok(60, 10), ok(60, 9), ok(60, 10)] } } });
    expect(box.querySelector('.tip')?.textContent).toContain('Repita a carga');
  });
});

describe('current set', () => {
  it('opens the first set not done yet', () => {
    const box = show({ [TODAY]: { sets: { sup: [ok(60, 8), ok(60, 8)] } } });
    expect(box.querySelector('.pl')?.textContent).toBe('Série 3 de 4');
  });
  it('honours a set picked by the user', () => {
    const box = show({ [TODAY]: { sets: { sup: [ok(60, 8), ok(60, 8)] } } }, () => {
      S.curSet = { sup: 0 };
    });
    expect(box.querySelector('.pl')?.textContent).toBe('Série 1 de 4');
    expect(box.querySelector('[data-a=ok]')?.textContent).toBe('Salvar alterações');
  });
});

describe('finished workout summary', () => {
  it('shows volume, change against the last same workout and load records', () => {
    const box = show({
      [PREV]: { fin: 1, sets: { sup: [ok(50, 10), ok(50, 10)] } },
      [TODAY]: { fin: 2, sets: { sup: [ok(60, 10), ok(60, 10)] } },
    });
    const text = box.textContent ?? '';
    expect(text).toContain('2 de 21 séries, 1.200 kg de volume.');
    expect(text).toContain('Volume +20% sobre o treino anterior.');
    expect(text).toContain('Recordes de carga: Supino reto: 60 kg.');
  });
});
