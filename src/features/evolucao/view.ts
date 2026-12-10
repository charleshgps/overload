import { t } from '../../i18n';
import { fromIso, mondayOf, shiftDays, toIso, type IsoDate } from '../../lib/dates';
import { esc } from '../../lib/html';
import { bodyWeight, bodyWeightSeries, completedDates, doneHistory, exerciseById, exerciseName, sessionOn, workouts } from '../../store/data';
import { fmt, fmtKg, shortDate } from '../../ui/format';

type Point = [IsoDate, number];

const series = (): Point[] => bodyWeightSeries();

function avg(end: IsoDate, n = 7): number | null {
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = bodyWeight(shiftDays(end, -i));
    if (x != null) v.push(x);
  }
  return v.length ? v.reduce((a, b) => a + b) / v.length : null;
}

function chart(): string {
  const s = series();
  if (s.length < 2) return `<p class="mut">${esc(t('evol.chartNeed'))}</p>`;
  const m = s.map(([d]): [IsoDate, number] => [d, avg(d) ?? 0]);
  const all = s.concat(m).map((x) => x[1]);
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (hi - lo < 1) {
    lo -= 0.5;
    hi += 0.5;
  }
  const t0 = fromIso(s[0][0]).getTime();
  const span = fromIso(s[s.length - 1][0]).getTime() - t0 || 1;
  const X = (d: IsoDate): number => 58 + ((fromIso(d).getTime() - t0) / span) * 532;
  const Y = (v: number): number => 10 + ((hi - v) / (hi - lo)) * 140;
  const line = (a: Point[]): string => a.map(([d, v]) => `${X(d).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
  const dots = s
    .map(([d, v]) => `<circle cx="${X(d)}" cy="${Y(v)}" r="3.5" fill="#aaa2e6"><title>${esc(shortDate(d))}: ${fmt(v, 1)}</title></circle>`)
    .join('');
  return `<svg viewBox="0 0 600 200" role="img" aria-label="${esc(t('evol.chartAria'))}"><g stroke="#3b3280"><line x1="58" x2="590" y1="10" y2="10"/><line x1="58" x2="590" y1="150" y2="150"/></g><g fill="#aaa2e6" font-size="19" font-family="Archivo Variable,sans-serif"><text x="0" y="17">${fmt(hi, 1)}</text><text x="0" y="157">${fmt(lo, 1)}</text><text x="58" y="190">${esc(shortDate(s[0][0]))}</text><text x="590" y="190" text-anchor="end">${esc(shortDate(s[s.length - 1][0]))}</text></g>${dots}<polyline fill="none" stroke="#8f84ea" stroke-width="3" points="${line(m)}"/></svg>`;
}

/**
 * Exercises with done sets, in the order of the first active workout that lists them (main
 * exercise, then its substitute); exercises no active workout lists come last, by first day done.
 */
function exerciseOrder(done: Set<string>): string[] {
  const out: string[] = [];
  const add = (id: string | null): void => {
    if (id && done.has(id) && !out.includes(id)) out.push(id);
  };
  for (const w of workouts()) {
    for (const we of w.exercises) {
      add(we.exerciseId);
      add(we.substituteId);
    }
  }
  for (const id of done) add(id);
  return out;
}

export function vEvol(): string {
  const today = toIso(new Date());
  const a = avg(today);
  const b = avg(shiftDays(today, -7));
  const diff = a != null && b != null ? a - b : null;
  const mon = mondayOf(today);
  const wk = Array.from({ length: 7 }, (_, i) => (sessionOn(shiftDays(mon, i))?.completedAt != null ? 1 : 0)).reduce<number>((x, y) => x + y, 0);
  const total = completedDates().length;
  const history = doneHistory();
  const rows = exerciseOrder(new Set(history.keys()))
    .map((id) => {
      const days = history.get(id) ?? [];
      const ex = exerciseById(id);
      const last = days[days.length - 1];
      if (!ex || !last) return '';
      const top = last.sets.reduce((acc, z) => ((z.kg ?? 0) >= (acc.kg ?? 0) ? z : acc), last.sets[0]);
      const best = Math.max(...days.flatMap((d) => d.sets.map((z) => z.kg ?? 0)));
      return `<tr><td>${esc(exerciseName(ex))}</td><td>${top.kg != null ? `${esc(fmtKg(top.kg))} × ` : ''}${esc(top.reps ?? '')} <span class="mut">${esc(shortDate(last.date))}</span></td><td>${best ? `${esc(fmtKg(best))} kg` : '–'}</td></tr>`;
    })
    .join('');
  const table = rows
    ? `<table><tr><th>${esc(t('common.exercise'))}</th><th>${esc(t('evol.colLast'))}</th><th>${esc(t('evol.colBest'))}</th></tr>${rows}</table>`
    : `<p class="mut">${esc(t('evol.empty'))}</p>`;
  return `<h1>${esc(t('tab.evol'))}</h1><div class="stats"><div class="stat"><b>${fmt(a, 1)}</b><span>${esc(t('evol.avg7'))}</span></div><div class="stat"><b>${diff == null ? '–' : (diff > 0 ? '+' : '') + fmt(diff, 2)}</b><span>${esc(t('evol.vsLastWeek'))}</span></div><div class="stat"><b>${esc(t('common.of', { done: wk, total: workouts().filter((w) => w.weekday != null).length }))}</b><span>${esc(t('evol.weekDone'))}</span></div><div class="stat"><b>${total}</b><span>${esc(t('evol.totalDone'))}</span></div></div>
 <section class="card"><h2>${esc(t('treino.weight'))}</h2>${chart()}<p class="mut">${esc(t('evol.chartLegend'))}</p></section>
 <section class="card"><h2>${esc(t('evol.loads'))}</h2>${table}</section>`;
}
