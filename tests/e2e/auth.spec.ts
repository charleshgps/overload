import { test, expect } from '@playwright/test';
import { seedDevice } from './fixtures';

test.use({ locale: 'pt-BR' });

test('first open without an account shows sign in', async ({ page }) => {
  await page.goto('/overload/');
  await expect(page.locator('#af')).toBeVisible();
  await expect(page.locator('#ae')).toBeVisible();
  await expect(page.locator('#ap')).toBeVisible();
  await expect(page.locator('#ax')).toBeVisible();
  await expect(page.locator('#an')).toBeVisible();
});

test('a seeded device without a session asks to sign in again', async ({ page }) => {
  await seedDevice(page);
  await expect(page.locator('#sync')).toHaveText('Entre de novo para sincronizar');
  await page.locator('#sync').click();
  await expect(page.locator('#af')).toBeVisible();
});

test('opens offline with an expired session', async ({ page, context }) => {
  await seedDevice(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();
  await expect(page.locator('#sync')).toHaveText('Offline');
});

test('first open offline explains that a connection is needed', async ({ page, context }) => {
  await page.goto('/overload/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#login .err')).toHaveText('Conecte-se à internet para entrar pela primeira vez.');
});

test('sign up form validates consent and password', async ({ page }) => {
  let signups = 0;
  await page.route('**/auth/v1/signup**', (route) => {
    signups++;
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto('/overload/');
  await page.locator('#an').click();
  await expect(page.locator('#ac')).toBeVisible();
  await page.fill('#ae', 'pessoa@example.com');
  await page.fill('#ap', '12345678');
  await page.fill('#ap2', '12345678');
  await page.locator('#af button[type=submit]').click();
  await expect(page.locator('#login .err')).toHaveText('Para criar a conta, marque a concordância.');

  await page.fill('#ae', 'pessoa@example.com');
  await page.fill('#ap', '1234567');
  await page.fill('#ap2', '1234567');
  await page.locator('#ac').check();
  await page.locator('#af button[type=submit]').click();
  await expect(page.locator('#login .err')).toHaveText('Use uma senha com pelo menos 8 caracteres.');
  expect(signups).toBe(0);
});

test('wrong credentials show a translated message', async ({ page }) => {
  await page.route('**/auth/v1/token**', (route) =>
    route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }),
    }),
  );
  await page.goto('/overload/');
  await page.fill('#ae', 'pessoa@example.com');
  await page.fill('#ap', 'qualquer1');
  await page.locator('#af button[type=submit]').click();
  await expect(page.locator('#login .err')).toHaveText('E-mail ou senha incorretos.');
});

test('logout can keep or erase device data', async ({ page }) => {
  await seedDevice(page);
  await page.locator('[data-a=tab][data-t=plano]').click();
  await page.locator('[data-a=logout]').click();
  await expect(page.locator('#lk')).toBeVisible();
  await page.locator('#le').click();
  await expect(page.locator('#af')).toBeVisible();
  const count = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('overload', 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const names = [...db.objectStoreNames];
    let n = 0;
    for (const name of names) {
      n += await new Promise<number>((resolve) => {
        const req = db.transaction(name).objectStore(name).count();
        req.onsuccess = () => resolve(req.result);
      });
    }
    db.close();
    return n;
  });
  expect(count).toBe(0);
});
