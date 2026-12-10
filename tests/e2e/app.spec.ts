import { test, expect, type Page } from '@playwright/test';

test.use({ locale: 'pt-BR' });

async function open(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00')); // Monday: Workout A
  await page.goto('/overload/');
  if (await page.locator('#lf').count()) {
    await page.fill('#lu', 'charles');
    await page.fill('#lp', 'abc123');
    if (await page.locator('#lp2').count()) await page.fill('#lp2', 'abc123');
    await page.locator('#lf button[type=submit]').click();
    await expect(page.locator('#login')).toHaveCount(0);
  }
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

  const stored = await page.evaluate(() => localStorage.getItem('treino-roxo'));
  expect(stored).toContain('"kg":60');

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

test('login: wrong password is rejected and the right one opens the app', async ({ page }) => {
  await open(page); // creates the access
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.fill('#lu', 'charles');
  await page.fill('#lp', 'errada');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('.err')).toBeVisible();
  await page.fill('#lp', 'abc123');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('#login')).toHaveCount(0);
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
  await expect(page.locator('#toast')).toHaveText('3 dias importados');
  const days = await page.evaluate(() => JSON.parse(localStorage.getItem('treino-roxo') as string).days);
  expect(days['2026-12-07'].peso).toBe(99.4); // kept
  expect(days['2026-11-30'].peso).toBe(101); // added
  expect(days['2026-12-09'].mode).toBe('short');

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

test('login: five wrong passwords lock the form for a while', async ({ page }) => {
  await open(page);
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await page.fill('#lu', 'charles');
  for (let i = 0; i < 5; i++) {
    await page.fill('#lp', 'errada');
    await page.locator('#lf button[type=submit]').click();
    await expect(page.locator('#lp')).toHaveValue(''); // the form is redrawn once the check finishes
    await expect(page.locator('.err')).toHaveText('Usuário ou senha incorretos.');
  }
  await page.fill('#lp', 'abc123');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('.err')).toHaveText('Muitas tentativas. Aguarde alguns segundos.');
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
      for (const line of text.split('\n')) if (PT_ONLY.test(line)) found.push(`${tab}: ${line.trim()}`);
    }
    expect(found).toEqual([]);
  });
}
