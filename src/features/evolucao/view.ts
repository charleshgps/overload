import { WORKOUTS } from '../../domain/workouts';
import { t } from '../../i18n';
import { fromIso, mondayOf, shiftDays, toIso, type IsoDate } from '../../lib/dates';
import { esc } from '../../lib/html';
import { parseNum } from '../../lib/numbers';
import { S } from '../../state';
import { dayRecord, setsOf } from '../../store/days';
import { fmt, fmtKg, shortDate } from '../../ui/format';

type Point = [IsoDate, number];

const pesoOf = (d: IsoDate): number | null => parseNum(dayRecord(S.days, d).peso);

function series(): Point[] {
  return Object.keys(S.days)
    .sort()
    .map((d): [IsoDate, number | null] => [d, pesoOf(d)])
    .filter((x): x is Point => x[1] != null);
}

function avg(end: IsoDate, n = 7): number | null {
  const v: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pesoOf(shiftDays(end, -i));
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

/** Every exercise key (plain and substitute) in catalog order, first occurrence wins. */
function exerciseKeys(): Map<string, string> {
  const names = new Map<string, string>();
  for (const w of Object.values(WORKOUTS)) {
    for (const e of w.exercises) {
      if (!names.has(e.id)) names.set(e.id, `ex.${e.id}`);
      if (e.hasAlt && !names.has(`${e.id}_a`)) names.set(`${e.id}_a`, `ex.${e.id}.alt`);
    }
  }
  return names;
}

const okSets = (d: IsoDate, k: string) => setsOf(S.days, d, k).filter((z) => z && z.ok);

export function vEvol(): string {
  const today = toIso(new Date());
  const a = avg(today);
  const b = avg(shiftDays(today, -7));
  const diff = a != null && b != null ? a - b : null;
  const mon = mondayOf(today);
  const wk = Array.from({ length: 7 }, (_, i) => (dayRecord(S.days, shiftDays(mon, i)).fin ? 1 : 0)).reduce<number>((x, y) => x + y, 0);
  const ds = Object.keys(S.days).filter((d) => dayRecord(S.days, d).fin);
  const rows = [...exerciseKeys()]
    .map(([k, nameKey]) => {
      const ds2 = Object.keys(S.days).filter((d) => okSets(d, k).length).sort();
      if (!ds2.length) return '';
      const lastDate = ds2[ds2.length - 1];
      const last = okSets(lastDate, k);
      const top = last.reduce((acc, z) => ((z.kg ?? 0) >= (acc.kg ?? 0) ? z : acc), last[0]);
      const best = Math.max(...ds2.flatMap((d) => okSets(d, k).map((z) => z.kg ?? 0)));
      return `<tr><td>${esc(t(nameKey))}</td><td>${top.kg != null ? `${fmtKg(top.kg)} × ` : ''}${top.r} <span class="mut">${esc(shortDate(lastDate))}</span></td><td>${best ? `${fmtKg(best)} kg` : '–'}</td></tr>`;
    })
    .join('');
  const table = rows
    ? `<table><tr><th>${esc(t('common.exercise'))}</th><th>${esc(t('evol.colLast'))}</th><th>${esc(t('evol.colBest'))}</th></tr>${rows}</table>`
    : `<p class="mut">${esc(t('evol.empty'))}</p>`;
  return `<h1>${esc(t('tab.evol'))}</h1><div class="stats"><div class="stat"><b>${fmt(a, 1)}</b><span>${esc(t('evol.avg7'))}</span></div><div class="stat"><b>${diff == null ? '–' : (diff > 0 ? '+' : '') + fmt(diff, 2)}</b><span>${esc(t('evol.vsLastWeek'))}</span></div><div class="stat"><b>${esc(t('common.of', { done: wk, total: 5 }))}</b><span>${esc(t('evol.weekDone'))}</span></div><div class="stat"><b>${ds.length}</b><span>${esc(t('evol.totalDone'))}</span></div></div>
 <section class="card"><h2>${esc(t('treino.weight'))}</h2>${chart()}<p class="mut">${esc(t('evol.chartLegend'))}</p></section>
 <section class="card"><h2>${esc(t('evol.loads'))}</h2>${table}</section>`;
}
