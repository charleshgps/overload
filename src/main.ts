import '@fontsource-variable/archivo/wdth.css';
import './styles/app.css';
import { render } from './app';
import { isUnlocked, showLogin } from './features/auth-local/lock';
import { bindHandlers } from './handlers';
import { initLocale } from './i18n';
import { S } from './state';
import { loadDays } from './store/days';
import { initTimer } from './ui/timer';

function startApp(): void {
  S.days = loadDays();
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
if (isUnlocked()) startApp();
else showLogin(startApp);
