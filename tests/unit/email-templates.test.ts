import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const read = (p: string): string => readFileSync(p, 'utf8');
/** config.jsonc without comments (none of its strings contain //). */
const config = (): { auth: Record<string, any> } => JSON.parse(read('supabase/config.jsonc').replace(/^\s*\/\/.*$/gm, '').replace(/,(\s*[}\]])/g, '$1'));

describe('auth e-mail templates', () => {
  for (const name of ['confirm', 'recovery']) {
    it(`${name}.html has the three languages and the link in each`, () => {
      const html = read(`supabase/templates/${name}.html`);
      expect(html).toContain('{{ if eq .Data.locale "en" }}');
      expect(html).toContain('{{ else if eq .Data.locale "es" }}');
      expect(html).toContain('{{ else }}');
      expect(html).toContain('{{ end }}');
      const links = html.match(/\{\{ \.ConfirmationURL \}\}/g) ?? [];
      expect(links.length).toBeGreaterThanOrEqual(3);
      // No external resources: the only URL is the confirmation link.
      expect(html).not.toMatch(/https?:\/\//);
      expect(html).not.toMatch(/<img|<link|<script/i);
      expect(html).toContain('#1d1745');
      expect(html).toContain('#8f84ea');
    });
  }

  it('config points to the templates and the production site url', () => {
    const { auth } = config();
    expect(auth.site_url).toBe('https://charleshgps.github.io/overload/');
    expect(auth.additional_redirect_urls).toEqual(
      expect.arrayContaining(['http://localhost:5173/overload/', 'http://localhost:4173/overload/']),
    );
    expect(auth.minimum_password_length).toBe(8);
    expect(auth.email.enable_confirmations).toBe(true);
    expect(auth.email.template.confirmation.content_path).toBe('./supabase/templates/confirm.html');
    expect(auth.email.template.recovery.content_path).toBe('./supabase/templates/recovery.html');
    expect(auth.email.template.confirmation.subject).toContain('confirm');
    expect(auth.email.template.recovery.subject).toMatch(/senha.*password.*contraseña/);
  });
});
