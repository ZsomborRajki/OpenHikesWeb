import type { Page } from '@playwright/test';
import type { LibraryHike } from '#lib/library/hike-library.ts';

// An existing v1 database, created in Playwright’s isolated context.
export async function savedHikes(page: Page, hikes: LibraryHike[], copies = 1) {
	await page.goto('/');
	await page.evaluate(
		({ rows, copies }) =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.open('openhikes-library', 1);
				request.onupgradeneeded = () => {
					const store = request.result.createObjectStore('hikes', { keyPath: 'id' });
					for (const row of rows) {
						if (copies === 1) store.add(row);
						else
							for (let i = 1; i <= copies; i++)
								store.add({ ...row, id: String(i), title: row.title + ' ' + String(i) });
					}
				};
				request.onsuccess = () => {
					request.result.close();
					resolve();
				};
				request.onerror = () => reject(new Error('Failed to seed'));
			}),
		{ rows: hikes, copies }
	);
	await page.getByRole('link', { name: 'My Hikes' }).click();
}
