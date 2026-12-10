import '@fontsource-variable/archivo/wdth.css';
import './styles/app.css';
import { render } from './app';
import { isUnlocked, showLogin } from './features/auth-local/lock';
import { openLocalDb } from './db/local';
import { bindHandlers } from './handlers';
import { initLocale } from './i18n';
import { S } from './state';
import { loadStore, onChange } from './store/data';
import { loadDays } from './store/days';
import { initTimer } from './ui/timer';

/** Loads the signed-in user's rows from the local database; with no account yet the store stays empty. */
async function loadData(): Promise<void> {
  try {
    const db = await openLocalDb();
    const userId = await db.getMeta<string>('userId');
    if (userId) await loadStore(db, userId);
  } catch {
    S.msg = 'common.storageError';
  }
}

async function startApp(): Promise<void> {
  S.days = loadDays(); // still read by Evolucao and Plano
  await loadData();
  onChange(render);
  S.ready = true;
  try {
    void navigator.storage?.persist?.();
  } catch {
    /* persistent storage not offered */
  }
  initTimer();
  bindHandlers();
  render();
}

initLocale();
const start = (): void => void startApp();
if (isUnlocked()) start();
else showLogin(start);
