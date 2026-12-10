import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '../../src/app';
import { openLocalDb } from '../../src/db/local';
import { bindHandlers } from '../../src/handlers';
import { setLocale } from '../../src/i18n';
import { S } from '../../src/state';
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
});
