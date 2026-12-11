// Account screens drawn over the app in #login: sign in, sign up, forgot password, new password,
// the first download after signing in, and the sign-out dialog.
import type { AuthError as SbAuthError } from '@supabase/supabase-js';
import type { LocalDb } from '../db/local';
import type { ProfileRow } from '../db/rows';
import { getLocale, setLocale, t, tp, LOCALES, type Locale } from '../i18n';
import { esc } from '../lib/html';
import { SyncEngine } from '../sync/engine';
import { supabaseRemote } from '../sync/supabase-remote';
import { getSupabase } from './client';
import { onSignedIn, signOut } from './session';
import { mountTurnstile, turnstileKey } from './turnstile';

export type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';

const LOGO =
  '<svg viewBox="100 30 312 420" role="img" aria-label="Overload"><circle cx="256" cy="292" r="104" fill="none" stroke="#8f84ea" stroke-width="38" stroke-linecap="round" stroke-dasharray="570 83.5" transform="rotate(326 256 292)"/><circle cx="256" cy="292" r="66" fill="none" stroke="#e7e3ff" stroke-width="5" opacity=".4"/><path d="M318 236C352 190 268 172 296 114" fill="none" stroke="#a99ff0" stroke-width="16" stroke-linecap="round"/><circle cx="306" cy="92" r="8" fill="#c9c3f7" opacity=".7"/><circle cx="284" cy="72" r="5.5" fill="#e7e3ff" opacity=".5"/><circle cx="300" cy="56" r="3.5" fill="#e7e3ff" opacity=".35"/></svg>';

const MIN_PASSWORD = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TERMS_VERSION = '0';

const redirectTo = (): string => `${location.origin}/overload/`;
const online = (): boolean => typeof navigator === 'undefined' || navigator.onLine !== false;

/** Catalog key for a Supabase Auth error; raw server messages are never shown. */
export function authErrorKey(e: unknown): string {
  const err = e as Partial<SbAuthError> & { name?: string };
  if (!online() || err?.name === 'AuthRetryableFetchError' || err?.status === 0 || e instanceof TypeError) return 'auth.err.network';
  switch (err?.code) {
    case 'invalid_credentials':
      return 'auth.err.credentials';
    case 'email_not_confirmed':
      return 'auth.err.notConfirmed';
    case 'user_already_exists':
    case 'email_exists':
      return 'auth.err.exists';
    case 'weak_password':
      return 'auth.err.weak';
    case 'same_password':
      return 'auth.err.samePassword';
    case 'captcha_failed':
      return 'auth.err.captcha';
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return 'auth.err.rate';
    case 'email_address_invalid':
    case 'validation_failed':
      return 'auth.err.email';
    default:
      return 'auth.err.generic';
  }
}

function overlay(): HTMLElement {
  let el = document.getElementById('login');
  if (!el) {
    el = document.createElement('div');
    el.id = 'login';
    document.body.appendChild(el);
  }
  return el;
}

export function closeAuth(): void {
  document.getElementById('login')?.remove();
}

/** First download for a user who just signed in, then their saved language. */
async function firstSync(db: LocalDb, userId: string): Promise<void> {
  const client = getSupabase();
  if (!client) return;
  await new SyncEngine(db, supabaseRemote(client)).run();
  const profile = (await db.all('profiles')).find((r) => r.id === userId) as ProfileRow | undefined;
  if (profile?.locale && LOCALES.includes(profile.locale)) setLocale(profile.locale as Locale);
}

/**
 * Draws an account screen. `onDone` runs with the user id once a user is signed in on this device
 * and the first download has finished (or, in 'reset', once the new password is saved).
 */
export function showAuth(db: LocalDb, mode: AuthMode, onDone: (userId: string) => void): void {
  const el = overlay();
  let email = '';
  let captcha: (() => string) | null = null;

  const val = (id: string): string => el.querySelector<HTMLInputElement>(id)?.value ?? '';
  const field = (id: string, key: string, type: string, auto: string, value = ''): string =>
    `<label>${esc(t(key))}<input id="${id}" type="${type}" autocomplete="${auto}" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(value)}"></label>`;
  const link = (id: string, key: string): string => `<button class="lnk" type="button" id="${id}">${esc(t(key))}</button>`;

  function info(key: string, params: Record<string, string> = {}, back = true): void {
    el.innerHTML = `<div class="box">${LOGO}<h1>${esc(t('app.name'))}</h1><p class="sub" role="status">${esc(t(key, params))}</p>${back ? link('ai', 'auth.haveAccount') : ''}</div>`;
    el.querySelector<HTMLElement>('#ai')?.addEventListener('click', () => go('signin'));
  }

  function go(next: AuthMode): void {
    mode = next;
    draw();
  }

  function draw(errKey = ''): void {
    if (!online() && mode !== 'reset') {
      el.innerHTML = `<div class="box">${LOGO}<h1>${esc(t('app.name'))}</h1><div class="err" role="alert">${esc(t('auth.needNetwork'))}</div><button class="p wide" type="button" id="ar">${esc(t('auth.retry'))}</button></div>`;
      el.querySelector<HTMLElement>('#ar')!.onclick = () => draw();
      return;
    }
    const err = errKey ? `<div class="err" role="alert">${esc(t(errKey))}</div>` : '';
    const parts: string[] = [];
    if (mode !== 'reset') parts.push(field('ae', 'auth.email', 'email', 'email', email));
    if (mode !== 'forgot') {
      const auto = mode === 'signin' ? 'current-password' : 'new-password';
      parts.push(field('ap', mode === 'reset' ? 'auth.newPassword' : 'auth.password', 'password', auto));
    }
    if (mode === 'signup' || mode === 'reset') parts.push(field('ap2', 'auth.repeat', 'password', 'new-password'));
    if (mode === 'signup') {
      parts.push(`<label class="chk"><input id="ac" type="checkbox"><span>${esc(t('auth.consent'))}</span></label>`);
      if (turnstileKey()) parts.push('<div id="ats"></div>');
    }
    const submit = { signin: 'auth.signin', signup: 'auth.signup', forgot: 'auth.sendLink', reset: 'auth.savePassword' }[mode];
    const links =
      mode === 'signin'
        ? link('ax', 'auth.forgot') + link('an', 'auth.createAccount')
        : mode === 'reset'
          ? ''
          : link('ai', 'auth.haveAccount');
    el.innerHTML = `<form id="af" novalidate>${LOGO}<h1>${esc(t('app.name'))}</h1><p class="sub">${esc(t(`auth.sub.${mode}`))}</p>${err}${parts.join('')}<button class="p wide" type="submit">${esc(t(submit))}</button>${links}</form>`;
    el.querySelector<HTMLElement>('#ax')?.addEventListener('click', () => go('forgot'));
    el.querySelector<HTMLElement>('#an')?.addEventListener('click', () => go('signup'));
    el.querySelector<HTMLElement>('#ai')?.addEventListener('click', () => go('signin'));
    const ats = el.querySelector<HTMLElement>('#ats');
    captcha = ats ? mountTurnstile(ats, getLocale()) : null;
    const form = el.querySelector<HTMLFormElement>('#af')!;
    form.onsubmit = (ev) => {
      ev.preventDefault();
      void submitForm(form);
    };
  }

  async function submitForm(form: HTMLFormElement): Promise<void> {
    const client = getSupabase();
    if (mode !== 'reset') email = val('#ae').trim();
    const pw = val('#ap');
    if (mode !== 'reset' && !EMAIL.test(email)) return draw('auth.err.email');
    if ((mode === 'signup' || mode === 'reset') && pw.length < MIN_PASSWORD) return draw('auth.err.passShort');
    if ((mode === 'signup' || mode === 'reset') && pw !== val('#ap2')) return draw('auth.err.mismatch');
    if (mode === 'signup' && !el.querySelector<HTMLInputElement>('#ac')?.checked) return draw('auth.err.consent');
    const captchaToken = captcha ? captcha() : undefined;
    if (mode === 'signup' && captcha && !captchaToken) return draw('auth.err.captcha');
    if (!client) return draw('auth.err.generic');
    form.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled = true;
    try {
      if (mode === 'signup') {
        const { error } = await client.auth.signUp({
          email,
          password: pw,
          options: {
            captchaToken,
            emailRedirectTo: redirectTo(),
            data: { locale: getLocale(), consent_at: new Date().toISOString(), terms_version: TERMS_VERSION },
          },
        });
        if (error) throw error;
        return info('auth.checkEmail', { email });
      }
      if (mode === 'forgot') {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
        if (error) throw error;
        return info('auth.linkSent', { email });
      }
      if (mode === 'reset') {
        const { data, error } = await client.auth.updateUser({ password: pw });
        if (error) throw error;
        return finish(data.user.id);
      }
      const { data, error } = await client.auth.signInWithPassword({ email, password: pw });
      if (error) throw error;
      return finish(data.user.id);
    } catch (e) {
      return draw(authErrorKey(e));
    }
  }

  async function finish(userId: string): Promise<void> {
    try {
      await onSignedIn(db, userId);
    } catch {
      return draw('auth.err.storage');
    }
    info('auth.loading', {}, false);
    try {
      await firstSync(db, userId);
    } catch {
      /* the scheduler retries; the app opens with what arrived */
    }
    closeAuth();
    onDone(userId);
  }

  draw();
}

/** Sign-out dialog: keep or erase this device's data; warns first about unsent changes. */
export async function showLogout(db: LocalDb, onOut: () => void): Promise<void> {
  let pending = 0;
  try {
    pending = await db.pendingCount();
  } catch {
    pending = 0;
  }
  const el = overlay();
  const warn = pending > 0 ? `<div class="err" role="alert">${esc(tp('auth.pendingWarning', pending))}</div>` : '';
  el.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-labelledby="lo-h">${LOGO}<h1 id="lo-h">${esc(t('auth.logout.title'))}</h1>${warn}<button class="p wide" type="button" id="lk">${esc(t('auth.logout.keep'))}</button><button class="wide" type="button" id="le">${esc(t('auth.logout.erase'))}</button><button class="lnk" type="button" id="lc">${esc(t('auth.cancel'))}</button></div>`;
  const out = (erase: boolean) => async () => {
    await signOut(db, erase);
    closeAuth();
    onOut();
  };
  el.querySelector<HTMLElement>('#lk')!.onclick = out(false);
  el.querySelector<HTMLElement>('#le')!.onclick = out(true);
  el.querySelector<HTMLElement>('#lc')!.onclick = closeAuth;
}
