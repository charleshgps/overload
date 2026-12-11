// Cloudflare Turnstile captcha for sign up, loaded only when that screen opens.
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

interface TurnstileApi {
  render(el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void; language?: string }): string;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | null = null;

function load(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing')));
    s.onerror = () => {
      loading = null;
      reject(new Error('turnstile failed to load'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export const turnstileKey = (): string => import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '';

/** Renders the widget into `el`; the getter returns the current token or '' until solved. */
export function mountTurnstile(el: HTMLElement, language: string): () => string {
  let token = '';
  void load()
    .then((api) =>
      api.render(el, {
        sitekey: turnstileKey(),
        language,
        callback: (tk) => (token = tk),
        'expired-callback': () => (token = ''),
      }),
    )
    .catch(() => {
      /* the submit then reports auth.err.captcha */
    });
  return () => token;
}
