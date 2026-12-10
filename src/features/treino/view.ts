import type { Mode, WorkoutId } from '../../domain/types';
import {
  WEEKDAY_WORKOUT, WORKOUTS, exerciseName, listExercises, normalizeMode, workoutFocus, workoutName,
  type ListedExercise,
} from '../../domain/workouts';
import { t } from '../../i18n';
import { mondayOf, shiftDays, toIso, weekdayOf, type IsoDate } from '../../lib/dates';
import { esc } from '../../lib/html';
import { S } from '../../state';
import { dayRecord, doneCount, lastSets, setsOf, workoutFor } from '../../store/days';
import { fmt, fmtKg, fmtSet, shortDate, weekdayLong, weekdayShort } from '../../ui/format';

const isHome = (w: WorkoutId): boolean => WORKOUTS[w].location === 'home';

/** The exercise list for a date, as the legacy `list(w, mode)` with home workouts always full. */
export function modeFor(w: WorkoutId, date: IsoDate): Mode {
  return isHome(w) ? 'full' : normalizeMode(dayRecord(S.days, date).mode);
}

export const listFor = (w: WorkoutId, date: IsoDate): ListedExercise[] => listExercises(w, modeFor(w, date));

function curKey(L: ListedExercise[]): string | null {
  if (S.openEx && L.some((e) => e.key === S.openEx)) return S.openEx;
  const f = L.find((e) => doneCount(S.days, S.date, e.key) < e.sets);
  return f ? f.key : null;
}

function curSetIdx(e: ListedExercise): number {
  const c = S.curSet[e.key];
  if (c != null && c < e.sets) return c;
  const s = setsOf(S.days, S.date, e.key);
  const j = Array.from({ length: e.sets }, (_, i) => i).find((i) => !s[i]?.ok);
  return j == null ? e.sets - 1 : j;
}

function vals(e: ListedExercise, j: number): { kg: number | null; r: number | null } {
  const s = setsOf(S.days, S.date, e.key);
  const z = s[j];
  if (z?.ok) return { kg: z.kg, r: z.r };
  const dr = S.draft[`${e.key}:${j}`];
  if (dr) return dr;
  const pv = s[j - 1];
  if (pv?.ok) return { kg: pv.kg, r: pv.r };
  const l = lastSets(S.days, e.key, S.date);
  if (l) {
    const q = l.sets[j] ?? l.sets[l.sets.length - 1];
    return { kg: q?.kg ?? null, r: q?.r ?? null };
  }
  return { kg: null, r: null };
}

function weekBar(): string {
  const mon = mondayOf(S.date);
  const now = toIso(new Date());
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = shiftDays(mon, i);
    const w = workoutFor(S.days, d);
    const w0 = WEEKDAY_WORKOUT[weekdayOf(d)];
    const fin = dayRecord(S.days, d).fin;
    const shown = w ?? w0;
    const mark = fin ? 'ok' : shown ? (isHome(shown) ? t('treino.homeShort') : shown) : '·';
    const aria = `${weekdayLong(d)} ${shortDate(d)}, ${w ? workoutName(w) : t('treino.ariaRest')}${fin ? `, ${t('treino.ariaDone')}` : ''}`;
    return `<button data-a="pick" data-d="${d}" class="${d === now ? 'now' : ''}" aria-pressed="${d === S.date}" aria-label="${esc(aria)}"><span>${esc(weekdayShort(d))}</span><b>${Number(d.slice(8))}</b><i>${esc(mark)}</i></button>`;
  }).join('');
  return `<div class="week" role="group" aria-label="${esc(t('treino.weekLabel'))}">${days}</div>`;
}

export function lastPeso(): number | null {
  const k = Object.keys(S.days).filter((d) => dayRecord(S.days, d).peso != null).sort();
  return k.length ? (dayRecord(S.days, k[k.length - 1]).peso ?? null) : null;
}

function pesoCard(): string {
  const p = dayRecord(S.days, S.date).peso;
  if (p != null && !S.editPeso) {
    return `<div class="card row sp"><span>${esc(t('treino.weight'))}</span><span class="row"><b class="num" style="font-size:26px">${fmt(p, 1)} kg</b><button data-a="editpeso" aria-label="${esc(t('treino.editWeightAria'))}">${esc(t('treino.edit'))}</button></span></div>`;
  }
  return `<div class="card"><h2>${esc(t('treino.weight'))}</h2><div class="row" style="flex-wrap:nowrap"><input type="number" inputmode="decimal" step="0.1" min="0" id="peso" placeholder="${fmt(lastPeso(), 1)}" aria-label="${esc(t('treino.weightAria'))}" value="${p != null ? esc(p) : ''}"><button class="p" data-a="savepeso" style="flex:none">${esc(t('treino.save'))}</button></div><p class="mut">${esc(t('treino.weightHint'))}</p></div>`;
}

function tip(e: ListedExercise, l: { date: IsoDate; sets: { kg: number | null; r: number | null; ok: boolean }[] } | null): string {
  if (!l) return '';
  const ok = l.sets.filter((z) => z && z.ok);
  const up = ok.length >= e.sets && ok.every((z) => (z.r ?? 0) >= e.repMax);
  const pct = e.core && ['agach', 'stiff', 'flex', 'ext'].includes(e.id) ? '5–10%' : '2–5%';
  return `${t('treino.last', { date: shortDate(l.date), sets: ok.map(fmtSet).join(', ') })} ${up ? t('treino.tipUp', { pct }) : t('treino.tipRepeat')}`;
}

const scheme = (e: ListedExercise): string =>
  t('treino.scheme', { sets: e.sets, min: e.repMin, max: e.repMax, unit: e.unit === 's' ? ' s' : '', rest: e.rest });

export function vTreino(): string {
  const w = workoutFor(S.days, S.date);
  const d = dayRecord(S.days, S.date);
  const now = toIso(new Date());
  const where = w ? ` · ${workoutFocus(w)} · ${isHome(w) ? t('treino.home') : t('treino.gym')}` : '';
  const head = `${weekBar()}<div class="row sp"><h1>${esc(w ? workoutName(w) : t('treino.restTitle'))}</h1>${S.date === now ? '' : `<button data-a="today">${esc(t('treino.goToday'))}</button>`}</div><p class="mut" style="margin-top:0">${esc(`${weekdayLong(S.date)}, ${shortDate(S.date)}${where}`)}</p>`;
  const pick = `<details><summary>${esc(t('treino.change'))}</summary><div class="row" style="margin:6px 0">${(Object.keys(WORKOUTS) as WorkoutId[]).map((k) => `<button data-a="wid" data-w="${k}" class="${k === w ? 'p' : ''}">${esc(workoutName(k))}</button>`).join('')}</div></details>`;
  if (!w) {
    const text = weekdayOf(S.date) === 6 ? t('treino.saturday') : t('treino.restAdvice');
    return `${head}${pesoCard()}<section class="card"><h2>${esc(t('treino.noWorkout'))}</h2><p>${esc(text)}</p></section>${pick}`;
  }
  const mode = modeFor(w, S.date);
  const L = listExercises(w, mode);
  const sig = `${S.date}|${w}|${mode}`;
  if (S.sig !== sig) {
    S.sig = sig;
    S.openEx = null;
    S.curSet = {};
    S.draft = {};
  }
  const total = L.reduce((a, e) => a + e.sets, 0);
  const made = L.reduce((a, e) => a + Math.min(e.sets, doneCount(S.days, S.date, e.key)), 0);
  const modes: [Mode, string][] = [['full', t('treino.mode.full')], ['short', t('treino.mode.short')], ['alt', t('treino.mode.alt')]];
  const seg = isHome(w)
    ? ''
    : `<div class="seg" role="group" aria-label="${esc(t('treino.versionLabel'))}">${modes.map(([k, n]) => `<button data-a="mode" data-m="${k}" aria-pressed="${mode === k}">${esc(n)}</button>`).join('')}</div>`;
  const first = L.every((e) => !lastSets(S.days, e.key, S.date))
    ? `<p class="mut" style="margin:10px 0 0">${esc(t('treino.firstTime'))}</p>`
    : '';
  const prog = `<div style="margin:12px 0 4px"><div class="row sp"><span class="mut">${esc(t('treino.setsDone'))}</span><b class="num" id="ttot" data-total="${total}">${esc(t('common.of', { done: made, total }))}</b></div><div class="track"><i id="tbar" style="width:${total ? (made / total) * 100 : 0}%"></i></div>${first}</div>`;
  const cur = curKey(L);
  const bwAll = isHome(w);
  const cards = L.map((e) => {
    const l = lastSets(S.days, e.key, S.date);
    const n = doneCount(S.days, S.date, e.key);
    const u = e.unit === 's' ? t('treino.unit.s') : t('treino.unit.reps');
    const bw = bwAll || e.unit === 's';
    const isOpen = cur === e.key;
    const all = setsOf(S.days, S.date, e.key);
    const ss = all.filter((z) => z && z.ok);
    const sub = n ? ss.map(fmtSet).join(' · ') : isOpen ? '' : scheme(e);
    const headBtn = `<button class="xh" data-a="open" data-k="${e.key}" aria-expanded="${isOpen}"><span><h3>${esc(exerciseName(e))}</h3><span class="mut" style="display:block;margin-top:3px">${esc(sub)}</span></span><span class="count">${n}/${e.sets}</span></button>`;
    const done = n >= e.sets ? 'done' : '';
    if (!isOpen) return `<section class="xr ${done}" id="ex-${e.key}">${headBtn}</section>`;
    const j = curSetIdx(e);
    const v = vals(e, j);
    const z = all[j];
    const kst = bw ? 1 : 2.5;
    const rst = e.unit === 's' ? 5 : 1;
    const chips = Array.from({ length: e.sets }, (_, i) => {
      const q = all[i];
      const aria = q?.ok ? t('treino.setAriaDone', { n: i + 1 }) : t('treino.setAria', { n: i + 1 });
      return `<button class="chip ${q?.ok ? 'ok' : ''} ${i === j ? 'cur' : ''}" data-a="sel" data-k="${e.key}" data-j="${i}" aria-pressed="${i === j}" aria-label="${esc(aria)}">${q?.ok ? esc(fmtSet(q)) : i + 1}</button>`;
    }).join('');
    const busy = e.hasAlt && mode === 'full'
      ? `<p class="mut" style="margin:8px 0 0">${esc(t('treino.busy', { name: t(`ex.${e.id}.alt`) }))}</p>`
      : '';
    return `<section class="xr open ${done}" id="ex-${e.key}">${headBtn}<p class="mut" style="margin:6px 0 0">${esc(scheme(e))}</p>${l ? `<p class="tip">${esc(tip(e, l))}</p>` : ''}
  <div class="chips" role="group" aria-label="${esc(t('treino.setsLabel'))}">${chips}</div>
  <div class="panel"><div class="pl">${esc(t('treino.setOf', { n: j + 1, total: e.sets }))}</div>
  <div class="step"><span>${bw ? '+ kg' : 'kg'}</span><button data-a="st" data-f="kg" data-d="${-kst}" aria-label="${esc(t('treino.decKg'))}">−</button><input type="number" inputmode="decimal" step="0.5" min="0" id="in-kg" data-f="kg" placeholder="${bw ? '0' : 'kg'}" aria-label="${esc(t('treino.kgAria'))}" value="${v.kg != null ? esc(v.kg) : ''}"><button data-a="st" data-f="kg" data-d="${kst}" aria-label="${esc(t('treino.incKg'))}">+</button></div>
  <div class="step"><span>${esc(u)}</span><button data-a="st" data-f="r" data-d="${-rst}" aria-label="${esc(t('treino.dec'))}">−</button><input type="number" inputmode="numeric" min="0" id="in-r" data-f="r" placeholder="${esc(u)}" aria-label="${esc(u)}" value="${v.r != null ? esc(v.r) : ''}"><button data-a="st" data-f="r" data-d="${rst}" aria-label="${esc(t('treino.inc'))}">+</button></div>
  <button class="p wide go" data-a="ok" data-k="${e.key}" data-j="${j}">${esc(z?.ok ? t('treino.saveChanges') : t('treino.setDone', { n: j + 1 }))}</button>${z?.ok ? `<button class="wide" data-a="undo" data-k="${e.key}" data-j="${j}">${esc(t('treino.undo'))}</button>` : ''}</div>
  ${busy}</section>`;
  }).join('');
  const fin = d.fin
    ? summary(S.date, L)
    : `<button class="p wide" data-a="finish" ${made ? '' : 'disabled'} style="${made ? '' : 'opacity:.5'}">${esc(t('treino.finish'))}</button>`;
  return `${head}${pesoCard()}${seg}${prog}<div class="list">${cards}</div>${fin}${pick}`;
}

const okSets = (date: IsoDate, key: string) => setsOf(S.days, date, key).filter((z) => z && z.ok);

function summary(date: IsoDate, L: ListedExercise[]): string {
  const all = Object.keys(S.days).filter((x) => x < date).sort();
  let vol = 0;
  const prs: string[] = [];
  L.forEach((e) => {
    const cur = okSets(date, e.key);
    vol += cur.reduce((a, z) => a + (z.kg ?? 0) * (z.r ?? 0), 0);
    const top = Math.max(0, ...cur.map((z) => z.kg ?? 0));
    const prev = all.flatMap((x) => okSets(x, e.key).map((z) => z.kg ?? 0));
    if (prev.length && top > Math.max(...prev)) prs.push(`${exerciseName(e)}: ${fmtKg(top)} kg`);
  });
  const w = workoutFor(S.days, date);
  const pv = w ? all.reverse().find((x) => dayRecord(S.days, x).fin && workoutFor(S.days, x) === w) : undefined;
  let cmp = '';
  if (w && pv) {
    const pl = listExercises(w, normalizeMode(dayRecord(S.days, pv).mode));
    const v0 = pl.reduce((a, e) => a + okSets(pv, e.key).reduce((b, z) => b + (z.kg ?? 0) * (z.r ?? 0), 0), 0);
    if (v0 > 0 && vol > 0) cmp = ` ${t('treino.volCmp', { sign: vol >= v0 ? '+' : '−', pct: fmt((Math.abs(vol - v0) / v0) * 100) })}`;
  }
  const made = L.reduce((a, e) => a + Math.min(e.sets, doneCount(S.days, date, e.key)), 0);
  const tot = L.reduce((a, e) => a + e.sets, 0);
  const volTxt = vol ? t('treino.volume', { kg: fmt(vol) }) : '';
  return `<section class="card"><h2>${esc(t('treino.finished'))}</h2><p>${esc(t('treino.summary', { made, total: tot, volume: volTxt }))}${esc(cmp)}</p>${prs.length ? `<p class="mut">${esc(t('treino.prs', { list: prs.join('; ') }))}</p>` : ''}<button class="wide" data-a="reopen">${esc(t('treino.reopen'))}</button></section>`;
}
