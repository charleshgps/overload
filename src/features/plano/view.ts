import type { WorkoutId } from '../../domain/types';
import { WORKOUTS, workoutFocus, workoutName } from '../../domain/workouts';
import { LOCALES, getLocale, t, tp } from '../../i18n';
import { parseStoredDate, toIso } from '../../lib/dates';
import { esc } from '../../lib/html';
import { S, persist } from '../../state';
import { buildBackup, mergeDays, parseBackup } from '../../store/days';
import { fullDate } from '../../ui/format';
import { toast } from '../../ui/toast';

const LAST_BACKUP_KEY = 'treino-lastbackup';

export function langCard(): string {
  const options = LOCALES.map(
    (l) => `<option value="${l}"${l === getLocale() ? ' selected' : ''}>${esc(t(`lang.${l}`))}</option>`,
  ).join('');
  return `<section class="card"><h2>${esc(t('lang.label'))}</h2><select id="lang" aria-label="${esc(t('lang.label'))}">${options}</select></section>`;
}

function vBackup(): string {
  let lb = '';
  try {
    lb = localStorage.getItem(LAST_BACKUP_KEY) ?? '';
  } catch {
    lb = '';
  }
  const last = parseStoredDate(lb);
  const status = last ? t('plano.lastBackup', { date: fullDate(last) }) : t('plano.noBackup');
  return `<section class="card"><h2>${esc(t('plano.backup'))}</h2><p class="mut">${esc(t('plano.backupText'))} ${esc(status)}</p><div class="row" style="display:flex;gap:10px;margin-top:12px"><button class="p" style="flex:1" data-a="export">${esc(t('plano.export'))}</button><button style="flex:1" data-a="import">${esc(t('plano.import'))}</button></div><button style="width:100%;margin-top:10px" data-a="logout">${esc(t('plano.logout'))}</button><input id="imp" type="file" accept="application/json,.json" hidden></section>`;
}

export function vPlano(): string {
  const cards = (Object.keys(WORKOUTS) as WorkoutId[])
    .map((k) => {
      const rows = WORKOUTS[k].exercises
        .map((e) => {
          const outside = e.core ? '' : ` <span class="mut">${esc(t('plano.notShort'))}</span>`;
          const sub = e.hasAlt ? `<br><span class="mut">${esc(t('plano.substitute', { name: t(`ex.${e.id}.alt`) }))}</span>` : '';
          return `<tr><td>${esc(t(`ex.${e.id}`))}${outside}${sub}</td><td>${e.sets} × ${e.repMin}–${e.repMax}${e.unit === 's' ? ' s' : ''}</td><td>${esc(e.rest)}</td></tr>`;
        })
        .join('');
      return `<section class="card"><h2>${esc(`${workoutName(k)}, ${workoutFocus(k).toLocaleLowerCase(getLocale())}`)}</h2><table><tr><th>${esc(t('common.exercise'))}</th><th>${esc(t('plano.colSets'))}</th><th>${esc(t('plano.colRest'))}</th></tr>${rows}</table></section>`;
    })
    .join('');
  return `<h1>${esc(t('tab.plano'))}</h1>${langCard()}<p class="mut">${esc(t('plano.intro'))}</p>${cards}<section class="card"><h2>${esc(t('plano.progression'))}</h2><p class="mut">${esc(t('plano.progressionText'))}</p></section>${vBackup()}`;
}

/** Shares the backup file when the device supports it; otherwise downloads it. */
export function doExport(after: () => void): void {
  const now = new Date();
  const isoDay = toIso(now); // local day, not UTC
  const name = `treino-backup-${isoDay}.json`;
  const txt = buildBackup(S.days, now);
  const done = (): void => {
    try {
      localStorage.setItem(LAST_BACKUP_KEY, isoDay);
    } catch {
      /* storage unavailable */
    }
    toast(t('plano.exported'));
    after();
  };
  try {
    const f = new File([txt], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [f] })) {
      navigator.share({ files: [f], title: name }).then(done).catch(() => undefined);
      return;
    }
  } catch {
    /* sharing unavailable: fall back to a download */
  }
  const u = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 4000);
  done();
}

/** Reads a backup file and merges it into the current data (the file wins on each day). */
export function importFile(input: HTMLInputElement, after: () => void): void {
  const file = input.files?.[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    input.value = '';
    let incoming;
    try {
      incoming = parseBackup(String(r.result));
    } catch {
      toast(t('plano.invalidFile'));
      return;
    }
    const n = Object.keys(incoming).length;
    if (n) {
      S.days = mergeDays(S.days, incoming);
      persist();
    }
    toast(tp('plano.imported', n));
    after();
  };
  r.readAsText(file);
}
