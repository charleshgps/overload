import { t } from '../../i18n';
import { esc } from '../../lib/html';

const AK = 'treino-auth';

export interface StoredAuth { u: string; s: string; h: string }

export function getAuth(): StoredAuth | null {
  try {
    return JSON.parse(localStorage.getItem(AK) ?? 'null') as StoredAuth | null;
  } catch {
    return null;
  }
}

export const isUnlocked = (): boolean => {
  try {
    return sessionStorage.getItem('tr-auth') === '1';
  } catch {
    return false;
  }
};

export const lockSession = (): void => {
  try {
    sessionStorage.removeItem('tr-auth');
  } catch {
    /* nothing to clear */
  }
};

const b64 = (a: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(a)));

async function hashPw(password: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, key, 256);
  return b64(bits);
}

export async function createAuth(user: string, password: string): Promise<void> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const auth: StoredAuth = { u: user.trim(), s: b64(salt), h: await hashPw(password, salt) };
  localStorage.setItem(AK, JSON.stringify(auth));
}

export async function verifyAuth(user: string, password: string): Promise<boolean> {
  const a = getAuth();
  if (!a || user.trim().toLowerCase() !== a.u.toLowerCase()) return false;
  const salt = Uint8Array.from(atob(a.s), (c) => c.charCodeAt(0));
  return (await hashPw(password, salt)) === a.h;
}

export function resetAll(): void {
  for (const k of [AK, 'treino-roxo', 'treino-lastbackup']) localStorage.removeItem(k);
}

const LOGO =
  '<svg viewBox="100 30 312 420" role="img" aria-label="Overload"><circle cx="256" cy="292" r="104" fill="none" stroke="#8f84ea" stroke-width="38" stroke-linecap="round" stroke-dasharray="570 83.5" transform="rotate(326 256 292)"/><circle cx="256" cy="292" r="66" fill="none" stroke="#e7e3ff" stroke-width="5" opacity=".4"/><path d="M318 236C352 190 268 172 296 114" fill="none" stroke="#a99ff0" stroke-width="16" stroke-linecap="round"/><circle cx="306" cy="92" r="8" fill="#c9c3f7" opacity=".7"/><circle cx="284" cy="72" r="5.5" fill="#e7e3ff" opacity=".5"/><circle cx="300" cy="56" r="3.5" fill="#e7e3ff" opacity=".35"/></svg>';

const MAX_FAILS = 5;
const LOCKOUT_MS = 30000;

/** Draws the create-access / sign-in screen over the app and calls `onUnlock` once the user is in. */
export function showLogin(onUnlock: () => void): void {
  let mode: 'new' | 'in' | 'reset' = getAuth() ? 'in' : 'new';
  let fails = 0;
  let until = 0;
  const el = document.createElement('div');
  el.id = 'login';
  document.body.appendChild(el);

  const unlock = (): void => {
    try {
      sessionStorage.setItem('tr-auth', '1');
    } catch {
      /* session storage unavailable: unlocked for this page only */
    }
    el.remove();
    onUnlock();
  };

  function draw(err = '', user = ''): void {
    if (mode === 'reset') {
      el.innerHTML = `<div class="box">${LOGO}<h1>${esc(t('login.reset.title'))}</h1><p class="sub">${esc(t('login.reset.text'))}</p><button class="p" id="lr">${esc(t('login.reset.confirm'))}</button><button class="lnk" id="lc">${esc(t('login.reset.cancel'))}</button></div>`;
      el.querySelector<HTMLElement>('#lr')!.onclick = () => {
        try {
          resetAll();
        } catch {
          /* storage unavailable */
        }
        mode = 'new';
        draw();
      };
      el.querySelector<HTMLElement>('#lc')!.onclick = () => {
        mode = 'in';
        draw();
      };
      return;
    }
    const nw = mode === 'new';
    const errBox = err ? `<div class="err" role="alert">${esc(err)}</div>` : '';
    el.innerHTML = `<form id="lf" autocomplete="on">${LOGO}<h1>${esc(t('app.name'))}</h1><p class="sub">${esc(t(nw ? 'login.subtitle.new' : 'login.subtitle.in'))}</p>${errBox}<label>${esc(t('login.user'))}<input id="lu" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(user)}"></label><label>${esc(t('login.password'))}<input id="lp" name="password" type="password" autocomplete="${nw ? 'new-password' : 'current-password'}"></label>${nw ? `<label>${esc(t('login.repeat'))}<input id="lp2" type="password" autocomplete="new-password"></label>` : ''}<button class="p wide" type="submit">${esc(t(nw ? 'login.create' : 'login.enter'))}</button>${nw ? '' : `<button class="lnk" type="button" id="lx">${esc(t('login.forgot'))}</button>`}</form>`;
    const form = el.querySelector<HTMLFormElement>('#lf')!;
    const forgot = el.querySelector<HTMLElement>('#lx');
    if (forgot) {
      forgot.onclick = () => {
        mode = 'reset';
        draw();
      };
    }
    const val = (id: string): string => el.querySelector<HTMLInputElement>(id)?.value ?? '';
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const un = val('#lu').trim();
      const pw = val('#lp');
      if (!(window.crypto && crypto.subtle)) return draw(t('login.err.crypto'), un);
      if (nw) {
        if (un.length < 2) return draw(t('login.err.userShort'), un);
        if (pw.length < 6) return draw(t('login.err.passShort'), un);
        if (pw !== val('#lp2')) return draw(t('login.err.mismatch'), un);
        try {
          await createAuth(un, pw);
        } catch {
          return draw(t('login.err.storage'), un);
        }
        return unlock();
      }
      if (Date.now() < until) return draw(t('login.err.wait'), un);
      if (await verifyAuth(un, pw)) return unlock();
      if (++fails >= MAX_FAILS) {
        fails = 0;
        until = Date.now() + LOCKOUT_MS;
      }
      return draw(t('login.err.wrong'), un);
    };
  }

  draw();
}
