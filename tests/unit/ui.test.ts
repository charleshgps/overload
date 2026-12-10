import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from '../../src/app';
import { setLocale } from '../../src/i18n';
import { S, setDay } from '../../src/state';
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

  it('re-translates the storage warning', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    S.ready = true;
    S.days = {};
    setDay('2026-12-07', (d) => {
      d.peso = 99;
    });
    render();
    expect(document.getElementById('msg')?.textContent).toBe('Este navegador não está guardando os dados.');
    setLocale('en');
    render();
    expect(document.getElementById('msg')?.textContent).toBe('This browser is not saving your data.');
  });
});
