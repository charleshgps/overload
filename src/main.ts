import '@fontsource-variable/archivo/wdth.css';
import './styles/app.css';
import { render } from './app';
import { isUnlocked, showLogin } from './features/auth-local/lock';
import { getSupabase } from './auth/client';
import { openLocalDb, type LocalDb } from './db/local';
import { setManualSync } from './features/sync/status';
import { bindHandlers } from './handlers';
import { initLocale } from './i18n';
import { S } from './state';
import { applyRemoteChanges, loadStore, onChange } from './store/data';
import { SyncEngine } from './sync/engine';
import { startScheduler } from './sync/scheduler';
import { supabaseRemote } from './sync/supabase-remote';
import { initTimer } from './ui/timer';

/** Loads the signed-in user's rows from the local database; with no account yet the store stays empty. */
async function loadData(): Promise<LocalDb | null> {
  try {
    const db = await openLocalDb();
    const userId = await db.getMeta<string>('userId');
    if (!userId) return null;
    await loadStore(db, userId);
    return db;
  } catch {
    S.msg = 'common.storageError';
    return null;
  }
}

/** Runs sync for a signed-in user in a build that has the Supabase keys. */
function startSync(db: LocalDb): void {
  const client = getSupabase();
  if (!client) return;
  const engine = new SyncEngine(db, supabaseRemote(client));
  S.sync = engine.status();
  engine.subscribe((s) => {
    S.sync = s;
    if (engine.changed() > 0) void applyRemoteChanges().then(render, render);
    else render();
  });
  const scheduler = startScheduler(engine);
  onChange(() => scheduler.request('write'));
  setManualSync(() => scheduler.request('manual'));
  scheduler.request('open');
}

async function startApp(): Promise<void> {
  const db = await loadData();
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
  if (db) startSync(db);
}

initLocale();
const start = (): void => void startApp();
if (isUnlocked()) start();
else showLogin(start);
