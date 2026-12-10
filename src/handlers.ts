import { render } from './app';
import { doExport, importFile } from './features/plano/view';
import { listFor } from './features/treino/view';
import { WORKOUTS } from './domain/workouts';
import type { Mode, WorkoutId } from './domain/types';
import { setLocale, t, type Locale } from './i18n';
import { toIso } from './lib/dates';
import { parseNum } from './lib/numbers';
import { S, setDay } from './state';
import { doneCount, setsOf, workoutFor } from './store/days';
import { addTimer, hideTimer, initTimer, keepAwake, startTimer, stopTimer } from './ui/timer';
import { toast } from './ui/toast';

const inputValue = (id: string): string => (document.getElementById(id) as HTMLInputElement | null)?.value ?? '';

function rememberDraft(): void {
  const okBtn = document.querySelector<HTMLElement>('[data-a=ok]');
  if (!okBtn) return;
  const { k, j } = okBtn.dataset;
  S.draft[`${k}:${j}`] = { kg: parseNum(inputValue('in-kg')), r: parseNum(inputValue('in-r')) };
}

function scrollToCard(key: string, smooth = false): void {
  document.getElementById(`ex-${key}`)?.scrollIntoView({ block: 'start', ...(smooth ? { behavior: 'smooth' } : {}) });
}

function logSet(b: HTMLElement): void {
  void keepAwake();
  const k = b.dataset.k ?? '';
  const j = Number(b.dataset.j);
  const w = workoutFor(S.days, S.date);
  if (!w) return;
  const L = listFor(w, S.date);
  const e2 = L.find((x) => x.key === k);
  if (!e2) return;
  const wasOk = !!setsOf(S.days, S.date, k)[j]?.ok;
  const kg = parseNum(inputValue('in-kg'));
  const r = parseNum(inputValue('in-r'));
  const bw = WORKOUTS[w].location === 'home' || e2.unit === 's';
  if (r == null || r <= 0 || (kg == null && !bw)) {
    toast(r == null || r <= 0 ? t('treino.needReps') : t('treino.needKg'));
    return;
  }
  setDay(S.date, (d) => {
    d.wid = d.wid ?? w;
    d.sets = d.sets ?? {};
    const a = (d.sets[k] = d.sets[k] ?? []);
    while (a.length <= j) a.push({ kg: null, r: null, ok: false });
    a[j] = { kg, r, ok: true };
  });
  delete S.draft[`${k}:${j}`];
  delete S.curSet[k];
  const done = doneCount(S.days, S.date, k) >= e2.sets;
  const all = L.every((x) => doneCount(S.days, S.date, x.key) >= x.sets);
  if (done && S.openEx === k) S.openEx = null;
  render();
  if (all) {
    hideTimer();
    toast(t('treino.allDone'));
  } else if (done) {
    const nx = L.find((x) => doneCount(S.days, S.date, x.key) < x.sets);
    if (nx) scrollToCard(nx.key, true);
    toast(t('treino.exDone'));
    if (!wasOk) startTimer(e2.restS);
  } else if (!wasOk) startTimer(e2.restS);
}

function onClick(ev: MouseEvent): void {
  if (!(ev.target instanceof Element)) return;
  const b = ev.target.closest<HTMLElement>('[data-a]');
  if (!b || !S.ready) return;
  const a = b.dataset.a;
  switch (a) {
    case 'tab':
      S.tab = (b.dataset.t as typeof S.tab) ?? 'treino';
      render();
      window.scrollTo(0, 0);
      return;
    case 'export':
      doExport(render);
      return;
    case 'logout':
      try {
        sessionStorage.removeItem('tr-auth');
      } catch {
        /* storage unavailable */
      }
      location.reload();
      return;
    case 'import':
      document.getElementById('imp')?.click();
      return;
    case 'tstop':
      stopTimer();
      return;
    case 'tadd':
      addTimer(30);
      return;
    case 'pick':
      S.date = b.dataset.d ?? S.date;
      S.editPeso = false;
      render();
      return;
    case 'today':
      S.date = toIso(new Date());
      S.editPeso = false;
      render();
      return;
    case 'editpeso':
      S.editPeso = true;
      render();
      document.getElementById('peso')?.focus();
      return;
    case 'savepeso': {
      const v = parseNum(inputValue('peso'));
      if (v == null || v <= 0) {
        toast(t('treino.weightInvalid'));
        return;
      }
      setDay(S.date, (d) => {
        d.peso = v;
      });
      S.editPeso = false;
      toast(t('treino.weightSaved'));
      render();
      return;
    }
    case 'wid':
      setDay(S.date, (d) => {
        d.wid = b.dataset.w as WorkoutId;
      });
      render();
      return;
    case 'mode':
      setDay(S.date, (d) => {
        d.mode = b.dataset.m as Mode;
      });
      render();
      return;
    case 'finish':
      setDay(S.date, (d) => {
        d.fin = Date.now();
      });
      toast(t('treino.finished'));
      render();
      window.scrollTo(0, 0);
      return;
    case 'reopen':
      setDay(S.date, (d) => {
        delete d.fin;
      });
      render();
      return;
    case 'open':
      S.openEx = b.dataset.k ?? null;
      render();
      if (b.dataset.k) scrollToCard(b.dataset.k);
      return;
    case 'sel':
      S.curSet[b.dataset.k ?? ''] = Number(b.dataset.j);
      render();
      return;
    case 'st': {
      const f = b.dataset.f;
      const i = document.getElementById(`in-${f}`) as HTMLInputElement | null;
      if (!i) return;
      let v = (parseNum(i.value) ?? 0) + Number(b.dataset.d);
      v = Math.max(0, Math.round(v * 100) / 100);
      i.value = String(v);
      rememberDraft();
      return;
    }
    case 'undo': {
      const k = b.dataset.k ?? '';
      const j = Number(b.dataset.j);
      setDay(S.date, (d) => {
        const z = d.sets?.[k]?.[j];
        if (z) z.ok = false;
      });
      S.draft = {};
      render();
      return;
    }
    case 'ok':
      logSet(b);
      return;
    default:
      return;
  }
}

function onInput(ev: Event): void {
  const el = ev.target;
  if (!S.ready || !(el instanceof HTMLElement) || !el.dataset.f || !document.getElementById('in-kg')) return;
  rememberDraft();
}

function onChange(ev: Event): void {
  const el = ev.target;
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLSelectElement)) return;
  if (el.id === 'lang') {
    setLocale(el.value as Locale);
    initTimer();
    render();
    return;
  }
  if (el instanceof HTMLInputElement && el.id === 'imp') importFile(el, render);
}

export function bindHandlers(): void {
  document.addEventListener('click', onClick);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
}
