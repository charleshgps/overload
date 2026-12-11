// Offers, once, to bring the days stage 1 kept in localStorage into the signed-in account.
// 'treino-roxo' is left in place as a safety copy; the old local password goes away.
import { t, tp } from '../../i18n';
import { readLegacyStorage, legacyToRows } from '../../legacy/days';
import { esc } from '../../lib/html';
import { legacyContextFrom } from '../../store/backup';
import { currentUserId, getStoreMeta, importRows, setStoreMeta, snapshot, workouts } from '../../store/data';
import { importMessage } from '../plano/view';

const META = 'legacyImport';
const OLD_PASSWORD = 'treino-auth';

type Decision = 'done' | 'dismissed';

let decided: Decision | null | undefined; // undefined until read from the local database

/** Reads the stored decision; call after the store is loaded. */
export async function loadLegacyDecision(): Promise<void> {
  try {
    decided = (await getStoreMeta<Decision>(META)) ?? null;
  } catch {
    decided = undefined;
  }
}

function legacyDays(): number {
  const days = readLegacyStorage();
  return days ? Object.keys(days).length : 0;
}

/** Card at the top of Treino; empty when there is nothing to offer. */
export function legacyPromptCard(): string {
  // The account's workouts must be here to map the old days onto them.
  if (decided !== null || workouts().length === 0) return '';
  const n = legacyDays();
  if (n === 0) return '';
  return `<section class="card" id="legacy"><p style="margin:0 0 12px">${esc(tp('import.found', n))}</p><div class="row" style="display:flex;gap:10px"><button class="p" style="flex:1" data-a="legacyimport">${esc(t('import.bring'))}</button><button style="flex:1" data-a="legacyskip">${esc(t('import.skip'))}</button></div></section>`;
}

async function decide(d: Decision): Promise<void> {
  decided = d;
  await setStoreMeta(META, d);
}

/** Imports the old days; returns the toast text. */
export async function bringLegacy(): Promise<string> {
  const days = readLegacyStorage();
  if (!days) {
    await decide('done');
    return tp('plano.imported', 0);
  }
  const converted = legacyToRows(days, legacyContextFrom(snapshot(), currentUserId()), new Date().toISOString());
  let unmapped = converted.unmapped;
  const n = await importRows(converted.rows, () => {
    unmapped++;
  });
  await decide('done');
  try {
    localStorage.removeItem(OLD_PASSWORD);
  } catch {
    /* storage unavailable */
  }
  return importMessage(n, unmapped);
}

export const skipLegacy = (): Promise<void> => decide('dismissed');
