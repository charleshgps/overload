import { t } from '../i18n';

let tick: number | null = null;
let restEnd = 0;
let lock: WakeLockSentinel | null = null;
let ac: AudioContext | null = null;
let beeped = false;
let listening = false;

const el = (id: string): HTMLElement | null => document.getElementById(id);

function unlockAudio(): void {
  try {
    if (!ac) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (C) ac = new C();
    }
    if (ac && ac.state === 'suspended') void ac.resume();
  } catch {
    /* audio unavailable */
  }
}

function beep(): void {
  try {
    if (!ac) return;
    const ctx = ac;
    [0, 0.28].forEach((d) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + d);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + d + 0.2);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(ctx.currentTime + d);
      o.stop(ctx.currentTime + d + 0.22);
    });
  } catch {
    /* audio unavailable */
  }
}

const remaining = (): number => Math.max(0, Math.ceil((restEnd - Date.now()) / 1000));

function paintLeft(l: number): void {
  const left = el('tleft');
  if (left) left.textContent = l ? `${Math.floor(l / 60)}:${String(l % 60).padStart(2, '0')}` : t('timer.next');
}

function drawTimer(): void {
  const l = remaining();
  paintLeft(l);
  if (l) return;
  if (tick != null) clearInterval(tick);
  tick = null;
  try {
    navigator.vibrate?.([200, 100, 200]);
  } catch {
    /* vibration unavailable */
  }
  if (!beeped) {
    beeped = true;
    beep();
  }
  setTimeout(() => {
    const box = el('timer');
    if (box && tick == null && Date.now() >= restEnd) box.hidden = true;
  }, 8000);
}

export function startTimer(seconds: number): void {
  unlockAudio();
  beeped = false;
  restEnd = Date.now() + seconds * 1000;
  const box = el('timer');
  if (box) box.hidden = false;
  if (tick != null) clearInterval(tick);
  tick = window.setInterval(drawTimer, 250);
  drawTimer();
}

/** The "+30 s" button: restarts with the time left plus `seconds`. */
export const addTimer = (seconds: number): void => startTimer(remaining() + seconds);

/** The "Skip" button. */
export function stopTimer(): void {
  if (tick != null) clearInterval(tick);
  tick = null;
  hideTimer();
}

/** Hides the bar without stopping the countdown (legacy behavior when every set is done). */
export function hideTimer(): void {
  const box = el('timer');
  if (box) box.hidden = true;
}

export async function keepAwake(): Promise<void> {
  try {
    if (navigator.wakeLock && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => {
        lock = null;
      });
    }
  } catch {
    /* wake lock refused */
  }
}

/** Fills the timer labels for the current language and, once, hooks page visibility. */
export function initTimer(): void {
  const label = el('tlabel');
  const add = el('tadd');
  const stop = el('tstop');
  if (label) label.textContent = t('timer.rest');
  if (add) add.textContent = t('timer.add30');
  if (stop) stop.textContent = t('timer.skip');
  if (!el('timer')?.hidden) paintLeft(remaining());
  if (listening) return;
  listening = true;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    void keepAwake();
    const box = el('timer');
    if (box && !box.hidden) drawTimer();
  });
}
