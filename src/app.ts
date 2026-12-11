import { vEvol } from './features/evolucao/view';
import { syncBadge } from './features/sync/status';
import { vPlano } from './features/plano/view';
import { vTreino } from './features/treino/view';
import { t } from './i18n';
import { esc } from './lib/html';
import { S, type AppState } from './state';

type Tab = AppState['tab'];

const ICON: Record<Tab, string> = {
  treino: '<path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"/>',
  evol: '<path d="M4 20V4M4 20h16M7 15l4-4 3 3 5-6"/>',
  plano: '<path d="M5 5h14M5 12h14M5 19h14"/>',
};

const TABS: [Tab, () => string][] = [
  ['treino', vTreino],
  ['evol', vEvol],
  ['plano', vPlano],
];

/** Draws the current tab and the menu, keeping the scroll position. */
export function render(): void {
  if (!S.ready) return;
  const app = document.getElementById('app');
  const nav = document.getElementById('nav');
  if (!app || !nav) return;
  const y = window.scrollY;
  const cur = TABS.find(([k]) => k === S.tab) ?? TABS[0];
  app.innerHTML = `${S.sync ? syncBadge(S.sync) : ''}<div class="warn" id="msg" ${S.msg ? '' : 'hidden'}>${S.msg ? esc(t(S.msg)) : ''}</div>${cur[1]()}`;
  nav.setAttribute('aria-label', t('nav.label'));
  nav.innerHTML = TABS.map(
    ([k]) =>
      `<button data-a="tab" data-t="${k}" ${k === S.tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>${esc(t(`tab.${k}`))}</button>`,
  ).join('');
  window.scrollTo(0, y);
}

/** Redraws only the sync badge, so a status change never wipes what the user is typing. */
export function renderSyncBadge(): void {
  if (!S.ready) return;
  const cur = document.getElementById('sync');
  if (!S.sync) return cur?.remove();
  if (cur) cur.outerHTML = syncBadge(S.sync);
  else document.getElementById('app')?.insertAdjacentHTML('afterbegin', syncBadge(S.sync));
}
