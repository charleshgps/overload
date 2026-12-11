import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, renderSyncBadge } from '../../src/app';
import { openLocalDb } from '../../src/db/local';
import { bindHandlers } from '../../src/handlers';
import { setLocale } from '../../src/i18n';
import { S } from '../../src/state';
import { syncBadge } from '../../src/features/sync/status';
import { loadStore, onChange } from '../../src/store/data';
import { initTimer, startTimer, stopTimer } from '../../src/ui/timer';

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  setLocale('pt-BR');
  document.body.innerHTML =
    '<main id="app"></main><nav id="nav"></nav><div id="toast" hidden></div><div id="timer" hidden><span id="tlabel"></span><b id="tleft"></b><button id="tadd"></button><button id="tstop"></button></div>';
});

describe('language switch', () => {
  it('re-translates the finished timer text', () => {
    initTimer();
    startTimer(0);
    expect(document.getElementById('tleft')?.textContent).toBe('Próxima série');
    setLocale('en');
    initTimer();
    expect(document.getElementById('tleft')?.textContent).toBe('Next set');
    stopTimer();
  });

  it('re-translates the storage warning', async () => {
    const db = await openLocalDb(`ui-${Math.random()}`);
    db.put = () => Promise.reject(new Error('full'));
    await loadStore(db, '00000000-0000-4000-8000-0000000000e2');
    const off = onChange(render);
    bindHandlers();
    S.ready = true;
    S.tab = 'treino';
    S.msg = '';
    S.date = '2026-12-07';
    render();
    (document.getElementById('peso') as HTMLInputElement).value = '99';
    document.querySelector<HTMLElement>('[data-a=savepeso]')?.click();
    await vi.waitFor(() => expect(S.msg).toBe('common.storageError'));
    off();
    expect(document.getElementById('msg')?.textContent).toBe('Este navegador não está guardando os dados.');
    setLocale('en');
    render();
    expect(document.getElementById('msg')?.textContent).toBe('This browser is not saving your data.');
  });

  it('the language picker in Plano also saves the locale on the profile', async () => {
    const db = await openLocalDb(`ui-${Math.random()}`);
    const U = '00000000-0000-4000-8000-0000000000e3';
    const at = '2026-12-01T00:00:00.000Z';
    const profile = {
      id: U, display_name: null, locale: 'pt-BR', weight_unit: 'kg', consent_at: at, terms_version: '1',
      created_at: at, updated_at: at, deleted_at: null,
    };
    await db.put('profiles', [profile]);
    await loadStore(db, U);
    bindHandlers();
    S.ready = true;
    S.tab = 'plano';
    S.msg = '';
    render();
    const sel = document.getElementById('lang') as HTMLSelectElement;
    sel.value = 'es';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(async () => expect((await db.all('profiles'))[0].locale).toBe('es'));
    expect(document.querySelector('h1')?.textContent).toBe('Plan');
  });
});

describe('sync badge', () => {
  it('badge texts in three languages', () => {
    const one = { state: 'pending' as const, pending: 1 };
    const text = () => {
      document.body.innerHTML = syncBadge(one);
      return document.getElementById('sync')?.textContent?.trim();
    };
    expect(text()).toBe('1 pendente');
    setLocale('en');
    expect(text()).toBe('1 pending');
    setLocale('es');
    expect(text()).toBe('1 pendiente');
    setLocale('pt-BR');
    document.body.innerHTML = syncBadge({ state: 'pending', pending: 3 });
    expect(document.getElementById('sync')?.textContent?.trim()).toBe('3 pendentes');
  });

  it('every state has a text and the button triggers sync', () => {
    for (const state of ['synced', 'offline', 'error', 'auth'] as const) {
      document.body.innerHTML = syncBadge({ state, pending: 0 });
      const b = document.getElementById('sync')!;
      expect(b.dataset.a).toBe('sync');
      expect(b.textContent?.trim()).not.toMatch(/^sync\./);
    }
  });

  it('the app shows the badge when there is a sync status', () => {
    S.ready = true;
    S.tab = 'plano';
    S.msg = '';
    S.sync = null;
    render();
    expect(document.getElementById('sync')).toBeNull();
    S.sync = { state: 'offline', pending: 2 };
    render();
    expect(document.getElementById('sync')?.textContent?.trim()).toBe('Offline');
    // A status change redraws only the badge: a typed value survives.
    const typed = document.createElement('input');
    typed.id = 'typed';
    document.getElementById('app')!.appendChild(typed);
    typed.value = '99.4';
    S.sync = { state: 'synced', pending: 0 };
    renderSyncBadge();
    expect(document.getElementById('sync')?.textContent?.trim()).toBe('Sincronizado');
    expect((document.getElementById('typed') as HTMLInputElement).value).toBe('99.4');
    S.sync = null;
    renderSyncBadge();
    expect(document.getElementById('sync')).toBeNull();
  });
});
