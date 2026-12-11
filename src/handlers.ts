import { render } from './app';
import { doExport, importFile } from './features/plano/view';
import { bringLegacy, skipLegacy } from './features/sync/import-prompt';
import { requestLogout, requestManualSync } from './features/sync/status';
import { listFor } from './features/treino/view';
import type { Mode } from './domain/types';
import { setLocale, t, type Locale } from './i18n';
import { toIso } from './lib/dates';
import { parseNum } from './lib/numbers';
import { S } from './state';
import {
  InvalidValueError, chooseWorkout, currentUserId, doneCount, finishSession, logSet as storeLogSet, reopenSession,
  saveBodyWeight, setMode, setProfileLocale, setsOf, unmarkSet, workoutFor,
} from './store/data';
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

/**
 * Follows a store write without blocking the screen (memory is already updated when the call
 * returns). `after` runs once the row is stored; a value the database would refuse shows a toast,
 * a storage failure shows the storage warning.
 */
function follow(p: Promise<void>, after?: () => void, invalidKey = 'treino.setInvalid'): void {
  p.then(after, (err: unknown) => {
    if (err instanceof InvalidValueError) toast(t(invalidKey));
    else {
      S.msg = 'common.storageError';
      render();
    }
  });
}

function logSet(b: HTMLElement): void {
  void keepAwake();
  const k = b.dataset.k ?? '';
  const j = Number(b.dataset.j);
  const w = workoutFor(S.date);
  if (!w) return;
  const L = listFor(w, S.date);
  const e2 = L.find((x) => x.key === k);
  if (!e2) return;
  const wasOk = !!setsOf(S.date, e2)[j]?.done;
  const kg = parseNum(inputValue('in-kg'));
  const r = parseNum(inputValue('in-r'));
  const bw = w.location === 'home' || e2.exercise.unit === 's';
  if (r == null || r <= 0 || (kg == null && !bw)) {
    toast(r == null || r <= 0 ? t('treino.needReps') : t('treino.needKg'));
    return;
  }
  const date = S.date;
  follow(storeLogSet(date, e2, j, kg, r), () => {
    delete S.draft[`${k}:${j}`];
    delete S.curSet[k];
    const done = doneCount(date, e2) >= e2.sets;
    const all = L.every((x) => doneCount(date, x) >= x.sets);
    if (done && S.openEx === k) S.openEx = null;
    render();
    if (all) {
      hideTimer();
      toast(t('treino.allDone'));
    } else if (done) {
      const nx = L.find((x) => doneCount(date, x) < x.sets);
      if (nx) scrollToCard(nx.key, true);
      toast(t('treino.exDone'));
      if (!wasOk) startTimer(e2.we.restS);
    } else if (!wasOk) startTimer(e2.we.restS);
  });
  render();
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
    case 'legacyimport':
      b.setAttribute('disabled', '');
      bringLegacy().then(
        (msg) => {
          toast(msg);
          render();
        },
        () => {
          S.msg = 'common.storageError';
          render();
        },
      );
      return;
    case 'legacyskip':
      follow(skipLegacy(), render);
      return;
    case 'sync':
      requestManualSync();
      return;
    case 'export':
      doExport(render);
      return;
    case 'logout':
      requestLogout();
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
      follow(saveBodyWeight(S.date, v), () => {
        S.editPeso = false;
        toast(t('treino.weightSaved'));
        render();
      }, 'treino.weightInvalid');
      render();
      return;
    }
    case 'wid':
      if (b.dataset.w) follow(chooseWorkout(S.date, b.dataset.w));
      render();
      return;
    case 'mode':
      follow(setMode(S.date, b.dataset.m as Mode));
      render();
      return;
    case 'finish':
      follow(finishSession(S.date));
      toast(t('treino.finished'));
      render();
      window.scrollTo(0, 0);
      return;
    case 'reopen':
      follow(reopenSession(S.date));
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
      const w = workoutFor(S.date);
      const l = w ? listFor(w, S.date).find((x) => x.key === k) : undefined;
      if (l) follow(unmarkSet(S.date, l, j));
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
    const locale = el.value as Locale;
    setLocale(locale);
    // Also kept on the profile, to follow the account to other devices (no store before sign in).
    if (currentUserId()) follow(setProfileLocale(locale));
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
