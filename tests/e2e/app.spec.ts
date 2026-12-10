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
