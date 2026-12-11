import type { Workout } from '../../domain/types';
import { LOCALES, getLocale, t, tp } from '../../i18n';
import { parseStoredDate, toIso } from '../../lib/dates';
import { esc } from '../../lib/html';
import { S } from '../../state';
import { buildBackupV2, legacyContextFrom, parseAnyBackup } from '../../store/backup';
import { currentUserId, exerciseName, importRows, listExercises, snapshot, workouts } from '../../store/data';
import { formatRest, fullDate } from '../../ui/format';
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
  return `<section class="card"><h2>${esc(t('plano.backup'))}</h2><p class="mut">${esc(t('plano.backupTextSynced'))} ${esc(status)}</p><div class="row" style="display:flex;gap:10px;margin-top:12px"><button class="p" style="flex:1" data-a="export">${esc(t('plano.export'))}</button><button style="flex:1" data-a="import">${esc(t('plano.import'))}</button></div><input id="imp" type="file" accept="application/json,.json" hidden></section>`;
}

function workoutCard(w: Workout): string {
  const alt = listExercises(w, 'alt');
  const rows = listExercises(w, 'full')
    .map((e) => {
      const outside = e.we.isCore ? '' : ` <span class="mut">${esc(t('plano.notShort'))}</span>`;
      const s = e.we.substituteId ? alt.find((x) => x.we.id === e.we.id && x.exercise.id === e.we.substituteId) : undefined;
      const sub = s ? `<br><span class="mut">${esc(t('plano.substitute', { name: exerciseName(s.exercise) }))}</span>` : '';
      const unit = e.exercise.unit === 's' ? ' s' : '';
      return `<tr><td>${esc(exerciseName(e.exercise))}${outside}${sub}</td><td>${esc(`${e.we.sets} × ${e.we.repMin}–${e.we.repMax}${unit}`)}</td><td>${esc(formatRest(e.we.restS))}</td></tr>`;
    })
    .join('');
  const title = w.focus ? `${w.name}, ${w.focus.toLocaleLowerCase(getLocale())}` : w.name;
  return `<section class="card"><h2>${esc(title)}</h2><table><tr><th>${esc(t('common.exercise'))}</th><th>${esc(t('plano.colSets'))}</th><th>${esc(t('plano.colRest'))}</th></tr>${rows}</table></section>`;
}

export function vPlano(): string {
  const cards = workouts().map(workoutCard).join('');
  return `<h1>${esc(t('tab.plano'))}</h1>${langCard()}<p class="mut">${esc(t('plano.intro'))}</p>${cards}<section class="card"><h2>${esc(t('plano.progression'))}</h2><p class="mut">${esc(t('plano.progressionText'))}</p></section>${vBackup()}${S.signedIn ? `<section class="card"><h2>${esc(t('auth.account'))}</h2><button class="wide" style="margin-top:10px" data-a="logout">${esc(t('plano.logout'))}</button></section>` : ''}`;
}

/** Shares the backup file when the device supports it; otherwise downloads it. */
export function doExport(after: () => void): void {
  const now = new Date();
  const isoDay = toIso(now); // local day, not UTC
  const name = `overload-backup-${isoDay}.json`;
  const txt = buildBackupV2(snapshot(), now);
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

/** The toast after an import: rows taken, plus the ones left out when there are any. */
export function importMessage(n: number, unmapped: number): string {
  const taken = tp('plano.imported', n);
  return unmapped > 0 ? `${taken}. ${tp('plano.unmapped', unmapped)}` : taken;
}

/**
 * Imports a backup file's text (v2 or the stage 1 format) into the store. Returns the rows taken
 * and the ones left out: unknown workouts or exercises, rows of other users, and rows the store
 * refuses as out of range. Throws Error('invalid-backup') for other files.
 */
export async function importBackup(text: string): Promise<{ n: number; unmapped: number }> {
  const parsed = parseAnyBackup(text, legacyContextFrom(snapshot(), currentUserId()), new Date().toISOString());
  let unmapped = parsed.unmapped;
  const n = await importRows(parsed.rows, () => {
    unmapped++;
  });
  return { n, unmapped };
}

/** Reads a backup file and imports its rows (a row replaces a stored one only when newer). */
export function importFile(input: HTMLInputElement, after: () => void): void {
  const file = input.files?.[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    input.value = '';
    importBackup(String(r.result)).then(
      ({ n, unmapped }) => {
        toast(importMessage(n, unmapped));
        after();
      },
      (err: unknown) => {
        if (err instanceof Error && err.message === 'invalid-backup') toast(t('plano.invalidFile'));
        else {
          S.msg = 'common.storageError';
          after();
        }
      },
    );
  };
  r.readAsText(file);
}
