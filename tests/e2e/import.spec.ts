import { test, expect, type Page } from '@playwright/test';
import { seedDevice } from './fixtures';

test.use({ locale: 'pt-BR' });

const LEGACY = JSON.stringify({
  days: {
    '2026-12-05': { peso: 98.2 },
    '2026-12-07': { wid: 'A', sets: { sup: [{ kg: 60, r: 8, ok: true }] } },
  },
});

async function openWithLegacy(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-07T09:00:00')); // Monday: Workout A
  await page.addInitScript((v) => {
    if (!localStorage.getItem('treino-roxo')) localStorage.setItem('treino-roxo', v);
    if (!localStorage.getItem('treino-auth')) localStorage.setItem('treino-auth', '{"u":"x","s":"y","h":"z"}');
  }, LEGACY);
  await seedDevice(page);
}

test('offers to bring legacy device data once', async ({ page }) => {
  await openWithLegacy(page);
  const card = page.locator('#legacy');
  await expect(card).toContainText('2 dias');
  await page.locator('[data-a=legacyimport]').click();
  await expect(page.locator('#toast')).toContainText('importado');
  await expect(card).toHaveCount(0);
  await expect(page.locator('#ttot')).toHaveText('1 de 21');
  expect(await page.evaluate(() => localStorage.getItem('treino-auth'))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('treino-roxo'))).toBe(LEGACY);
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();
  await expect(page.locator('#ttot')).toHaveText('1 de 21');
  await expect(card).toHaveCount(0);
});

test('dismiss keeps the data untouched', async ({ page }) => {
  await openWithLegacy(page);
  await expect(page.locator('#legacy')).toBeVisible();
  await page.locator('[data-a=legacyskip]').click();
  await expect(page.locator('#legacy')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('treino-roxo'))).toBe(LEGACY);
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();
  await expect(page.locator('#legacy')).toHaveCount(0);
});
