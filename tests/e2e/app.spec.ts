import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seedDevice } from './fixtures';

/** Workout names and focus are the user's own data (created in their language), not interface text. */
const USER_TEXT = (JSON.parse(readFileSync('tests/fixtures/starter.json', 'utf8')).workouts as { name: string; focus: string | null }[])
  .flatMap((w) => [w.name, w.focus ?? ''])
  .filter(Boolean)
  .sort((a, b) => b.length - a.length);

test.use({ locale: 'pt-BR' });

async function open(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00')); // Monday: Workout A
  await seedDevice(page);
}

test('logs a set, shows progress, and switches language', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page);

  await expect(page.getByText('Treino A').first()).toBeVisible();
  await page.locator('#in-kg').fill('60');
  await page.locator('#in-r').fill('8');
  await page.locator('[data-a=ok]').click();
  await expect(page.locator('#ttot')).toHaveText('1 de 21');

  const pendingSets = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('overload', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const rows = await new Promise<{ kg: number; reps: number; _dirty: number }[]>((resolve) => {
      const req = db.transaction('set_logs').objectStore('set_logs').getAll();
      req.onsuccess = () => resolve(req.result);
    });
    db.close();
    return rows.map((r) => [r.kg, r.reps, r._dirty]);
  });
  expect(pendingSets).toEqual([[60, 8, 1]]);

  await page.locator('[data-a=tab][data-t=plano]').click();
  await page.locator('#lang').selectOption('en');
  await expect(page.locator('[data-a=tab][data-t=treino]')).toContainText('Workout');
  await page.locator('[data-a=tab][data-t=treino]').click();
  await expect(page.locator('#ttot')).toHaveText('1 of 21');

  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toContainText('Workout');
  expect(errors).toEqual([]);
});

test('records the morning weight and shows it on the progress tab', async ({ page }) => {
  await open(page);
  await page.locator('#peso').fill('99.4');
  await page.locator('[data-a=savepeso]').click();
  await page.locator('[data-a=tab][data-t=evol]').click();
  await expect(page.getByText('99,4').first()).toBeVisible();
});

test('has no horizontal scroll on any tab', async ({ page }) => {
  await open(page);
  for (const tab of ['treino', 'evol', 'plano']) {
    await page.locator(`[data-a=tab][data-t=${tab}]`).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow, tab).toBe(false);
  }
});

test('uses the Archivo font for text and number fields', async ({ page }) => {
  await open(page);
  const fonts = await page.evaluate(() => [
    getComputedStyle(document.body).fontFamily,
    getComputedStyle(document.querySelector('#peso, #in-kg') as Element).fontFamily,
    getComputedStyle(document.querySelector('.week b') as Element).fontFamily,
    getComputedStyle(document.querySelector('.count') as Element).fontFamily,
  ]);
  for (const f of fonts) expect(f).toContain('Archivo');
});

test('native controls use the dark color scheme', async ({ page }) => {
  await open(page);
  const scheme = await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name=color-scheme]')?.content);
  expect(scheme).toBe('dark');
});

const backup = (days: Record<string, unknown>) => ({
  name: 'treino-backup.json',
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ app: 'treino-roxo', v: 1, days, at: '2026-12-01T10:00:00.000Z' })),
});

test('import merges a legacy backup and reads its Portuguese modes', async ({ page }) => {
  await open(page);
  await page.locator('#peso').fill('99.4');
  await page.locator('[data-a=savepeso]').click();
  await page.locator('[data-a=tab][data-t=plano]').click();
  await page.locator('#imp').setInputFiles(
    backup({ '2026-11-30': { peso: 101 }, '2026-12-08': { mode: 'cheia' }, '2026-12-09': { mode: 'curto' } }),
  );
  await expect(page.locator('#toast')).toHaveText('3 registros importados');

  await page.locator('[data-a=tab][data-t=treino]').click();
  await page.locator('[data-a=pick][data-d="2026-12-09"]').click(); // Wednesday: Workout B, "curto"
  await expect(page.locator('[data-a=mode][data-m=short]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ttot')).toHaveText('0 de 15');

  await page.locator('[data-a=tab][data-t=plano]').click();
  await page.locator('#imp').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') });
  await expect(page.locator('#toast')).toHaveText('Arquivo inválido');
});

test('workout modes change the exercise list', async ({ page }) => {
  await open(page);
  await page.locator('[data-a=mode][data-m=short]').click();
  await expect(page.locator('.xr')).toHaveCount(5);
  await expect(page.locator('#ttot')).toHaveText('0 de 14');
  await page.locator('[data-a=mode][data-m=alt]').click();
  await expect(page.locator('.xr h3').first()).toHaveText('Supino com halteres');
  await page.locator('[data-a=mode][data-m=full]').click();
  await expect(page.locator('.xr')).toHaveCount(7);
});

test('rest timer starts after a set, adds 30 s and can be skipped', async ({ page }) => {
  await open(page);
  await page.locator('#in-kg').fill('60');
  await page.locator('#in-r').fill('8');
  await page.locator('[data-a=ok]').click();
  await expect(page.locator('#timer')).toBeVisible();
  await expect(page.locator('#tleft')).toHaveText('2:30');
  await page.locator('#tadd').click();
  await expect(page.locator('#tleft')).toHaveText('3:00');
  await page.locator('#tstop').click();
  await expect(page.locator('#timer')).toBeHidden();
});

/** Portuguese words from the pt-BR catalog that never appear in the en or es texts ("Peso" is Spanish too). */
const PT_ONLY = /\b(Treino|treinos?|Séries|séries?|Concluir|Salvar|Editar|Exercício|Evolução|Plano|academia|hoje|Sair|Supino|Remada|Agachamento|Cadeira|Próxima|Pular|Último|Nenhum|Arquivo|Usuário|Senha|Esqueci|Apagar|Substituto|Recordes|Desmarcar)\b/;

for (const lang of ['en', 'es']) {
  test(`no Portuguese left on any tab in ${lang}`, async ({ page }) => {
    await open(page);
    await page.locator('#in-kg').fill('60');
    await page.locator('#in-r').fill('8');
    await page.locator('[data-a=ok]').click();
    await page.locator('[data-a=tab][data-t=plano]').click();
    await page.locator('#lang').selectOption(lang);
    const found: string[] = [];
    for (const tab of ['treino', 'evol', 'plano']) {
      await page.locator(`[data-a=tab][data-t=${tab}]`).click();
      const text = await page.evaluate(() => {
        const attrs = [...document.querySelectorAll('[aria-label],[placeholder],title')].map(
          (e) => `${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('placeholder') ?? ''} ${e.textContent ?? ''}`,
        );
        return `${document.body.innerText}\n${attrs.join('\n')}`;
      });
      const ui = USER_TEXT.reduce((acc, u) => acc.split(u).join(''), text);
      for (const line of ui.split('\n')) if (PT_ONLY.test(line)) found.push(`${tab}: ${line.trim()}`);
    }
    expect(found).toEqual([]);
  });
}
