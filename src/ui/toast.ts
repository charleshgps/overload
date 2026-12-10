let toastT: number | undefined;

export function toast(text: string): void {
  const e = document.getElementById('toast');
  if (!e) return;
  const timer = document.getElementById('timer');
  e.style.top = timer && !timer.hidden ? 'calc(78px + env(safe-area-inset-top))' : '';
  e.textContent = text;
  e.hidden = false;
  clearTimeout(toastT);
  toastT = window.setTimeout(() => {
    e.hidden = true;
  }, 2600);
}
