import { test, expect } from '@playwright/test';

test('opens offline after the first visit and keeps the data', async ({ page, context }) => {
  await page.goto('/overload/');
  await page.fill('#lu', 'charles');
  await page.fill('#lp', 'abc123');
  await page.fill('#lp2', 'abc123');
  await page.locator('#lf button[type=submit]').click();
  await expect(page.locator('#login')).toHaveCount(0);
  await page.locator('#peso').fill('99.4');
  await page.locator('[data-a=savepeso]').click();

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // the service worker takes control
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();
  await expect(page.locator('.card.row.sp b.num')).toContainText('99.4') // default browser locale here is en-US;

  const manifest = await page.evaluate(() => (document.querySelector('link[rel=manifest]') as HTMLLinkElement).href);
  expect(manifest).toContain('/overload/');
});
