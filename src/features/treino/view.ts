import { legacyPromptCard } from '../sync/import-prompt';
import type { Listed, Mode, SetLog, Workout } from '../../domain/types';
import { t } from '../../i18n';
import { mondayOf, shiftDays, toIso, weekdayOf, type IsoDate } from '../../lib/dates';
import { esc } from '../../lib/html';
import { S } from '../../state';
import {
  bestKgBefore, bodyWeight, bodyWeightSeries, completedDates, doneCount, exerciseName, lastSets, listExercises,
  modeFor, sessionOn, setsOf, workoutFor, workouts,
} from '../../store/data';
import { fmt, fmtKg, fmtSet, formatRest, shortDate, weekdayLong, weekdayShort } from '../../ui/format';

const isHome = (w: Workout): boolean => w.location === 'home';
const isDone = (z: SetLog | undefined): z is SetLog => !!z && z.done;
const LEGS = ['agach', 'stiff', 'flex', 'ext'];

/** The exercise list of a workout on a date (home workouts are always full). */
export const listFor = (w: Workout, date: IsoDate): Listed[] => listExercises(w, modeFor(w, date));

/** The exercise as listed in full mode: the main one, also when `l` shows its substitute. */
const mainOf = (w: Workout, l: Listed): Listed | undefined => listExercises(w, 'full').find((x) => x.we.id === l.we.id);

function curKey(L: Listed[]): string | null {
  if (S.openEx && L.some((e) => e.key === S.openEx)) return S.openEx;
  const f = L.find((e) => doneCount(S.date, e) < e.sets);
  return f ? f.key : null;
}

function curSetIdx(e: Listed): number {
  const c = S.curSet[e.key];
  if (c != null && c < e.sets) return c;
  const s = setsOf(S.date, e);
  const j = Array.from({ length: e.sets }, (_, i) => i).find((i) => !s[i]?.done);
  return j == null ? e.sets - 1 : j;
}

function vals(e: Listed, j: number): { kg: number | null; r: number | null } {
  const s = setsOf(S.date, e);
  const z = s[j];
  if (z?.done) return { kg: z.kg, r: z.reps };
  const dr = S.draft[`${e.key}:${j}`];
  if (dr) return dr;
  const pv = s[j - 1];
  if (pv?.done) return { kg: pv.kg, r: pv.reps };
  const l = lastSets(e.exercise.id, S.date);
  if (l) {
    const q = l.sets[j] ?? l.sets[l.sets.length - 1];
    return { kg: q?.kg ?? null, r: q?.reps ?? null };
  }
  return { kg: null, r: null };
}

/** The short mark of a workout in the week bar: its template code ("A"), or its initial. */
const markOf = (w: Workout): string =>
  isHome(w) ? t('treino.homeShort') : (w.templateCode ?? w.name.charAt(0).toLocaleUpperCase());

function weekBar(): string {
  const mon = mondayOf(S.date);
  const now = toIso(new Date());
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = shiftDays(mon, i);
    const w = workoutFor(d);
    const fin = sessionOn(d)?.completedAt != null;
    const mark = fin ? 'ok' : w ? markOf(w) : '·';
    const aria = `${weekdayLong(d)} ${shortDate(d)}, ${w ? w.name : t('treino.ariaRest')}${fin ? `, ${t('treino.ariaDone')}` : ''}`;
    return `<button data-a="pick" data-d="${d}" class="${d === now ? 'now' : ''}" aria-pressed="${d === S.date}" aria-label="${esc(aria)}"><span>${esc(weekdayShort(d))}</span><b>${Number(d.slice(8))}</b><i>${esc(mark)}</i></button>`;
  }).join('');
  return `<div class="week" role="group" aria-label="${esc(t('treino.weekLabel'))}">${days}</div>`;
}

function lastPeso(): number | null {
  const all = bodyWeightSeries();
  return all.length ? all[all.length - 1][1] : null;
}

function pesoCard(): string {
  const p = bodyWeight(S.date);
  if (p != null && !S.editPeso) {
    return `<div class="card row sp"><span>${esc(t('treino.weight'))}</span><span class="row"><b class="num" style="font-size:26px">${fmt(p, 1)} kg</b><button data-a="editpeso" aria-label="${esc(t('treino.editWeightAria'))}">${esc(t('treino.edit'))}</button></span></div>`;
  }
  return `<div class="card"><h2>${esc(t('treino.weight'))}</h2><div class="row" style="flex-wrap:nowrap"><input type="number" inputmode="decimal" step="0.1" min="0" id="peso" placeholder="${fmt(lastPeso(), 1)}" aria-label="${esc(t('treino.weightAria'))}" value="${p != null ? esc(p) : ''}"><button class="p" data-a="savepeso" style="flex:none">${esc(t('treino.save'))}</button></div><p class="mut">${esc(t('treino.weightHint'))}</p></div>`;
}

function tip(w: Workout, e: Listed, l: { date: IsoDate; sets: (SetLog | undefined)[] }): string {
  const ok = l.sets.filter(isDone);
  const up = ok.length >= e.sets && ok.every((z) => (z.reps ?? 0) >= e.we.repMax);
  // As in stage 1: core leg exercises (and their substitutes) progress faster.
  const slug = mainOf(w, e)?.exercise.slug ?? '';
  const pct = e.we.isCore && LEGS.includes(slug) ? '5–10%' : '2–5%';
  return `${t('treino.last', { date: shortDate(l.date), sets: ok.map(fmtSet).join(', ') })} ${up ? t('treino.tipUp', { pct }) : t('treino.tipRepeat')}`;
}

const scheme = (e: Listed): string =>
  t('treino.scheme', {
    sets: e.sets, min: e.we.repMin, max: e.we.repMax, unit: e.exercise.unit === 's' ? ' s' : '', rest: formatRest(e.we.restS),
  });

export function vTreino(): string {
  const w = workoutFor(S.date);
  const now = toIso(new Date());
  const where = w ? `${w.focus ? ` · ${w.focus}` : ''} · ${isHome(w) ? t('treino.home') : t('treino.gym')}` : '';
  const head = `${legacyPromptCard()}${weekBar()}<div class="row sp"><h1>${esc(w ? w.name : t('treino.restTitle'))}</h1>${S.date === now ? '' : `<button data-a="today">${esc(t('treino.goToday'))}</button>`}</div><p class="mut" style="margin-top:0">${esc(`${weekdayLong(S.date)}, ${shortDate(S.date)}${where}`)}</p>`;
  const pick = `<details><summary>${esc(t('treino.change'))}</summary><div class="row" style="margin:6px 0">${workouts().map((k) => `<button data-a="wid" data-w="${esc(k.id)}" class="${k.id === w?.id ? 'p' : ''}">${esc(k.name)}</button>`).join('')}</div></details>`;
  if (!w) {
    const text = weekdayOf(S.date) === 6 ? t('treino.saturday') : t('treino.restAdvice');
    return `${head}${pesoCard()}<section class="card"><h2>${esc(t('treino.noWorkout'))}</h2><p>${esc(text)}</p></section>${pick}`;
  }
  const mode = modeFor(w, S.date);
  const L = listExercises(w, mode);
  const sig = `${S.date}|${w.id}|${mode}`;
  if (S.sig !== sig) {
    S.sig = sig;
    S.openEx = null;
    S.curSet = {};
    S.draft = {};
  }
  const total = L.reduce((a, e) => a + e.sets, 0);
  const made = L.reduce((a, e) => a + Math.min(e.sets, doneCount(S.date, e)), 0);
  const modes: [Mode, string][] = [['full', t('treino.mode.full')], ['short', t('treino.mode.short')], ['alt', t('treino.mode.alt')]];
  const seg = isHome(w)
    ? ''
    : `<div class="seg" role="group" aria-label="${esc(t('treino.versionLabel'))}">${modes.map(([k, n]) => `<button data-a="mode" data-m="${k}" aria-pressed="${mode === k}">${esc(n)}</button>`).join('')}</div>`;
  const first = L.every((e) => !lastSets(e.exercise.id, S.date))
    ? `<p class="mut" style="margin:10px 0 0">${esc(t('treino.firstTime'))}</p>`
    : '';
  const prog = `<div style="margin:12px 0 4px"><div class="row sp"><span class="mut">${esc(t('treino.setsDone'))}</span><b class="num" id="ttot" data-total="${total}">${esc(t('common.of', { done: made, total }))}</b></div><div class="track"><i id="tbar" style="width:${total ? (made / total) * 100 : 0}%"></i></div>${first}</div>`;
  const cur = curKey(L);
  const bwAll = isHome(w);
  const cards = L.map((e) => {
    const l = lastSets(e.exercise.id, S.date);
    const n = doneCount(S.date, e);
    const u = e.exercise.unit === 's' ? t('treino.unit.s') : t('treino.unit.reps');
    const bw = bwAll || e.exercise.unit === 's';
    const isOpen = cur === e.key;
    const all = setsOf(S.date, e);
    const ss = all.filter(isDone);
    const sub = n ? ss.map(fmtSet).join(' · ') : isOpen ? '' : scheme(e);
    const k = esc(e.key);
    const headBtn = `<button class="xh" data-a="open" data-k="${k}" aria-expanded="${isOpen}"><span><h3>${esc(exerciseName(e.exercise))}</h3><span class="mut" style="display:block;margin-top:3px">${esc(sub)}</span></span><span class="count">${n}/${e.sets}</span></button>`;
    const done = n >= e.sets ? 'done' : '';
    if (!isOpen) return `<section class="xr ${done}" id="ex-${k}">${headBtn}</section>`;
    const j = curSetIdx(e);
    const v = vals(e, j);
    const z = all[j];
    const kst = bw ? 1 : 2.5;
    const rst = e.exercise.unit === 's' ? 5 : 1;
    const chips = Array.from({ length: e.sets }, (_, i) => {
      const q = all[i];
      const aria = q?.done ? t('treino.setAriaDone', { n: i + 1 }) : t('treino.setAria', { n: i + 1 });
      return `<button class="chip ${q?.done ? 'ok' : ''} ${i === j ? 'cur' : ''}" data-a="sel" data-k="${k}" data-j="${i}" aria-pressed="${i === j}" aria-label="${esc(aria)}">${q?.done ? esc(fmtSet(q)) : i + 1}</button>`;
    }).join('');
    const alt = e.we.substituteId && mode === 'full' ? listExercises(w, 'alt').find((x) => x.we.id === e.we.id) : undefined;
    const busy = alt && alt.key !== e.key
      ? `<p class="mut" style="margin:8px 0 0">${esc(t('treino.busy', { name: exerciseName(alt.exercise) }))}</p>`
      : '';
    return `<section class="xr open ${done}" id="ex-${k}">${headBtn}<p class="mut" style="margin:6px 0 0">${esc(scheme(e))}</p>${l ? `<p class="tip">${esc(tip(w, e, l))}</p>` : ''}
  <div class="chips" role="group" aria-label="${esc(t('treino.setsLabel'))}">${chips}</div>
  <div class="panel"><div class="pl">${esc(t('treino.setOf', { n: j + 1, total: e.sets }))}</div>
  <div class="step"><span>${bw ? '+ kg' : 'kg'}</span><button data-a="st" data-f="kg" data-d="${-kst}" aria-label="${esc(t('treino.decKg'))}">−</button><input type="number" inputmode="decimal" step="0.5" min="0" id="in-kg" data-f="kg" placeholder="${bw ? '0' : 'kg'}" aria-label="${esc(t('treino.kgAria'))}" value="${v.kg != null ? esc(v.kg) : ''}"><button data-a="st" data-f="kg" data-d="${kst}" aria-label="${esc(t('treino.incKg'))}">+</button></div>
  <div class="step"><span>${esc(u)}</span><button data-a="st" data-f="r" data-d="${-rst}" aria-label="${esc(t('treino.dec'))}">−</button><input type="number" inputmode="numeric" min="0" id="in-r" data-f="r" placeholder="${esc(u)}" aria-label="${esc(u)}" value="${v.r != null ? esc(v.r) : ''}"><button data-a="st" data-f="r" data-d="${rst}" aria-label="${esc(t('treino.inc'))}">+</button></div>
  <button class="p wide go" data-a="ok" data-k="${k}" data-j="${j}">${esc(z?.done ? t('treino.saveChanges') : t('treino.setDone', { n: j + 1 }))}</button>${z?.done ? `<button class="wide" data-a="undo" data-k="${k}" data-j="${j}">${esc(t('treino.undo'))}</button>` : ''}</div>
  ${busy}</section>`;
  }).join('');
  const fin = sessionOn(S.date)?.completedAt != null
    ? summary(w, S.date, L)
    : `<button class="p wide" data-a="finish" ${made ? '' : 'disabled'} style="${made ? '' : 'opacity:.5'}">${esc(t('treino.finish'))}</button>`;
  return `${head}${pesoCard()}${seg}${prog}<div class="list">${cards}</div>${fin}${pick}`;
}

const okSets = (date: IsoDate, l: Listed): SetLog[] => setsOf(date, l).filter(isDone);
const volumeOf = (date: IsoDate, L: Listed[]): number =>
  L.reduce((a, e) => a + okSets(date, e).reduce((b, z) => b + (z.kg ?? 0) * (z.reps ?? 0), 0), 0);

function summary(w: Workout, date: IsoDate, L: Listed[]): string {
  const vol = volumeOf(date, L);
  const prs: string[] = [];
  L.forEach((e) => {
    const top = Math.max(0, ...okSets(date, e).map((z) => z.kg ?? 0));
    const prev = bestKgBefore(e.exercise.id, date);
    if (prev != null && top > prev) prs.push(`${exerciseName(e.exercise)}: ${fmtKg(top)} kg`);
  });
  const pv = completedDates().filter((x) => x < date).reverse().find((x) => workoutFor(x)?.id === w.id);
  let cmp = '';
  if (pv) {
    const v0 = volumeOf(pv, listFor(w, pv));
    if (v0 > 0 && vol > 0) cmp = ` ${t('treino.volCmp', { sign: vol >= v0 ? '+' : '−', pct: fmt((Math.abs(vol - v0) / v0) * 100) })}`;
  }
  const made = L.reduce((a, e) => a + Math.min(e.sets, doneCount(date, e)), 0);
  const tot = L.reduce((a, e) => a + e.sets, 0);
  const volTxt = vol ? t('treino.volume', { kg: fmt(vol) }) : '';
  return `<section class="card"><h2>${esc(t('treino.finished'))}</h2><p>${esc(t('treino.summary', { made, total: tot, volume: volTxt }))}${esc(cmp)}</p>${prs.length ? `<p class="mut">${esc(t('treino.prs', { list: prs.join('; ') }))}</p>` : ''}<button class="wide" data-a="reopen">${esc(t('treino.reopen'))}</button></section>`;
}
