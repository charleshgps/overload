import { t, tp } from '../../i18n';
import { esc } from '../../lib/html';
import type { SyncStatus } from '../../sync/engine';

/** Small status button at the top corner; a tap asks for a sync now. */
export function syncBadge(s: SyncStatus): string {
  const text = s.state === 'pending' ? tp('sync.pending', s.pending) : t(`sync.${s.state}`);
  const cls = s.state === 'error' || s.state === 'auth' ? 'sync bad' : s.state === 'synced' ? 'sync ok' : 'sync';
  return `<button data-a="sync" id="sync" class="${cls}" aria-live="polite">${esc(text)}</button>`;
}

let manual: (() => void) | null = null;

/** Set by main once sync is running; the badge tap calls it. */
export function setManualSync(fn: (() => void) | null): void {
  manual = fn;
}

export function requestManualSync(): void {
  manual?.();
}

let logout: (() => void) | null = null;

/** Set by main: opens the sign-out dialog. */
export function setLogout(fn: (() => void) | null): void {
  logout = fn;
}

export function requestLogout(): void {
  logout?.();
}
