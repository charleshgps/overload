import { test, expect, type Browser, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { remoteEnv } from '../remote/env';

const env = remoteEnv();
const email = `overload-e2e+${Date.now()}@example.com`;
const password = `Pw-${Date.now()}-e2e`;
const MONDAY = new Date('2026-12-07T09:00:00'); // Workout A

const admin = () => createClient(env!.url, env!.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function userId(): Promise<string | null> {
  const { data } = await admin().auth.admin.listUsers({ perPage: 1000 });
  return data.users.find((u) => u.email === email)?.id ?? null;
}

async function newDevice(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.clock.setFixedTime(MONDAY);
  await page.goto('/overload/');
  await expect(page.locator('#af')).toBeVisible();
  return page;
}

async function signIn(page: Page): Promise<void> {
  await page.fill('#ae', email);
  await page.fill('#ap', password);
  await page.locator('#af button[type=submit]').click();
  await expect(page.locator('#login')).toHaveCount(0, { timeout: 30_000 });
}

test.describe('account against the remote test project', () => {
  test.skip(!env, 'needs .env.test');

  test.afterAll(async () => {
    if (!env) return;
    const id = await userId();
    if (id) await admin().auth.admin.deleteUser(id);
  });

  test('create account, train offline, sync, open on a second device', async ({ browser }) => {
    // Device 1 creates the account.
    const d1 = await newDevice(browser);
    await d1.locator('#an').click();
    await d1.fill('#ae', email);
    await d1.fill('#ap', password);
    await d1.fill('#ap2', password);
    await d1.locator('#ac').check();
    await d1.locator('#af button[type=submit]').click();
    await expect(d1.locator('#login .sub, #login .err').first()).toBeVisible();
    await expect(d1.locator('#login .err')).toHaveCount(0);
    if (await d1.locator('#ai').count()) {
      // The project asks for e-mail confirmation: confirm with the service key, then sign in.
      const id = await userId();
      expect(id).not.toBeNull();
      await admin().auth.admin.updateUserById(id!, { email_confirm: true });
      await d1.locator('#ai').click();
    }
    if (await d1.locator('#af').count()) await signIn(d1);
    await expect(d1.getByText('Treino A').first()).toBeVisible();

    // Morning weight online, then a set offline.
    await d1.locator('#peso').fill('99.4');
    await d1.locator('[data-a=savepeso]').click();
    await expect(d1.locator('#sync')).toHaveText('Sincronizado', { timeout: 20_000 });
    await d1.context().setOffline(true);
    await d1.locator('#in-kg').fill('60');
    await d1.locator('#in-r').fill('8');
    await d1.locator('[data-a=ok]').click();
    await expect(d1.locator('#ttot')).toHaveText('1 de 21');
    await expect(d1.locator('#sync')).toHaveText('Offline', { timeout: 10_000 });

    // Back online: the 'online' event syncs.
    await d1.context().setOffline(false);
    await expect(d1.locator('#sync')).toHaveText('Sincronizado', { timeout: 20_000 });

    // Device 2 signs in and gets both.
    const d2 = await newDevice(browser);
    await signIn(d2);
    await expect(d2.locator('#ttot')).toHaveText('1 de 21');
    await expect(d2.locator('.card.row.sp b.num')).toContainText('99,4');
  });
});
