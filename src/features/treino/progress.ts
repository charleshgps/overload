import { t } from '../../i18n';
import { S } from '../../state';
import { doneCount, workoutFor } from '../../store/days';
import { listFor } from './view';

/** Updates the progress bar and the per-exercise counters without a full render. */
export function progress(): void {
  const w = workoutFor(S.days, S.date);
  if (!w) return;
  const L = listFor(w, S.date);
  const made = L.reduce((a, e) => a + Math.min(e.sets, doneCount(S.days, S.date, e.key)), 0);
  const tot = document.getElementById('ttot');
  const bar = document.getElementById('tbar');
  if (tot) {
    const total = Number(tot.dataset.total) || 0;
    tot.textContent = t('common.of', { done: made, total });
    if (bar) bar.style.width = `${(made / (total || 1)) * 100}%`;
  }
  L.forEach((e) => {
    const c = document.getElementById(`ex-${e.key}`);
    if (!c) return;
    const n = doneCount(S.days, S.date, e.key);
    c.classList.toggle('done', n >= e.sets);
    const count = c.querySelector('.count');
    if (count) count.textContent = `${n}/${e.sets}`;
  });
}
