import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const FIXTURE_USER = '00000000-0000-4000-8000-0000000000e2';
const starter = JSON.parse(readFileSync('tests/fixtures/starter.json', 'utf8')) as Record<string, Record<string, unknown>[]>;

/**
 * Opens the app as a device where FIXTURE_USER is signed in with no live session: the starter
 * plan is in IndexedDB (already synced) and no network call is needed to use the app.
 */
export async function seedDevice(page: Page, opts: { locale?: string } = {}): Promise<void> {
  await page.goto('/overload/');
  await expect(page.locator('#af')).toBeVisible(); // the app has created its database
  await page.evaluate(
    async ({ tables, user, locale }) => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('overload', 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const names = [...Object.keys(tables), 'meta'];
      const tx = db.transaction(names, 'readwrite');
      for (const [name, rows] of Object.entries(tables)) for (const r of rows) tx.objectStore(name).put({ ...r, _dirty: 0 });
      tx.objectStore('meta').put(user, 'userId');
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
      if (locale) localStorage.setItem('overload-locale', locale);
    },
    { tables: starter, user: FIXTURE_USER, locale: opts.locale ?? '' },
  );
  await page.reload();
  await expect(page.locator('[data-a=tab][data-t=treino]')).toBeVisible();
}
