import { test, expect } from '@playwright/test';
import { seedDevice } from './fixtures';

test('opens offline after the first visit and keeps the data', async ({ page, context }) => {
  await seedDevice(page);
  await page.locator('#peso').fill('99.4');
  await page.locator('[data-a=savepeso]').click();
  // The screen updates before IndexedDB commits: wait for the row before reloading.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const req = indexedDB.open('overload', 1);
            req.onsuccess = () => {
              const c = req.result.transaction('body_weights').objectStore('body_weights').count();
              c.onsuccess = () => {
                req.result.close();
                resolve(c.result);
              };
            };
          }),
      ),
    )
    .toBe(1);

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // the service worker takes control
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();
  await expect(page.locator('.card.row.sp b.num')).toContainText('99.4') // default browser locale here is en-US;

  const manifest = await page.evaluate(() => (document.querySelector('link[rel=manifest]') as HTMLLinkElement).href);
  expect(manifest).toContain('/overload/');
});
