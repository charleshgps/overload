import '@fontsource-variable/archivo/wdth.css';
import './styles/app.css';
import { render, renderSyncBadge } from './app';
import { getSupabase } from './auth/client';
import { showAuth, showLogout } from './auth/screens';
import { deviceUserId } from './auth/session';
import { openLocalDb, type LocalDb } from './db/local';
import { loadLegacyDecision } from './features/sync/import-prompt';
import { setLogout, setManualSync } from './features/sync/status';
import { bindHandlers } from './handlers';
import { initLocale } from './i18n';
import { S } from './state';
import { afterWrites, applyRemoteChanges, loadStore, onChange } from './store/data';
import { SyncEngine } from './sync/engine';
import { startScheduler } from './sync/scheduler';
import { supabaseRemote } from './sync/supabase-remote';
import { initTimer } from './ui/timer';

let started = false;

/** After a sign-in once the app is running (expired session, other user, new password): start over. */
function signedInAgain(): void {
  location.reload();
}

/** Runs sync for the signed-in user in a build that has the Supabase keys. */
function startSync(db: LocalDb): void {
  const client = getSupabase();
  if (!client) return;
  const engine = new SyncEngine(db, supabaseRemote(client));
  S.sync = engine.status();
  engine.subscribe((s) => {
    S.sync = s;
    if (engine.changed() > 0) void applyRemoteChanges().then(render, render);
    else renderSyncBadge();
  });
  const scheduler = startScheduler(engine);
  onChange(() => {
    scheduler.request('write');
    // The badge shows the change as pending once it is on disk, not 'synced' during the debounce.
    void afterWrites().then(() => engine.refreshPending());
  });
  setManualSync(() => {
    if (S.sync?.state === 'auth' && navigator.onLine) showAuth(db, 'signin', signedInAgain);
    else scheduler.request('manual');
  });
  scheduler.request('open');
}

async function startApp(db: LocalDb | null, userId: string | null): Promise<void> {
  started = true;
  if (db && userId) {
    try {
      await loadStore(db, userId);
      await loadLegacyDecision();
      S.signedIn = true;
    } catch {
      S.msg = 'common.storageError';
    }
  }
  onChange(render);
  S.ready = true;
  try {
    void navigator.storage?.persist?.();
  } catch {
    /* persistent storage not offered */
  }
  initTimer();
  bindHandlers();
  if (db) setLogout(() => void showLogout(db, () => location.reload()));
  render();
  if (db && S.signedIn) startSync(db);
}

async function boot(): Promise<void> {
  initLocale();
  let db: LocalDb;
  try {
    db = await openLocalDb();
  } catch {
    S.msg = 'common.storageError';
    return startApp(null, null);
  }
  // The password link comes back here with a recovery session.
  getSupabase()?.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') showAuth(db, 'reset', started ? signedInAgain : (uid) => void startApp(db, uid));
  });
  const userId = await deviceUserId(db).catch(() => null);
  if (userId) return startApp(db, userId);
  showAuth(db, 'signin', (uid) => void startApp(db, uid));
}

void boot();
