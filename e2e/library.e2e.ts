import type { Page } from '@playwright/test';
import { build } from 'vite';
import { walk, value } from '#lib/library/library.fixtures.ts';
import { expect, test } from './support/app.ts';

async function bundle() {
	const result = await build({
		configFile: false,
		logLevel: 'silent',
		build: {
			write: false,
			lib: { entry: 'e2e/support/library.ts', formats: ['iife'], name: 'LibraryTest' }
		}
	});
	const [bundle] = [result].flat();
	if (!bundle || !('output' in bundle)) throw new Error('Expected one script');
	return bundle.output[0].code;
}

let code: string;
test.beforeAll(async () => {
	code = await bundle();
});
async function open(page: Page) {
	await page.route('/library-test', (route) =>
		route.fulfill({
			contentType: 'text/html',
			body: '<!doctype html><script src="/library-test.js"></script>'
		})
	);
	await page.route('/library-test.js', (route) =>
		route.fulfill({ contentType: 'text/javascript', body: code })
	);
	await page.goto('/library-test');
}

test('a clock and pause survive closing the tab and opening another', async ({ page, context }) => {
	await open(page);
	const hike = walk();
	const saved = value(await page.evaluate((data) => window.harness.library.save(data, null), hike));
	await page.close();
	const next = await context.newPage();
	await open(next);
	expect(value(await next.evaluate(() => window.harness.library.load('lake')))).toEqual({
		revision: saved.revision,
		hike
	});
	await next.reload();
	expect(value(await next.evaluate(() => window.harness.library.list()))).toEqual([saved]);
});

test('each tab hears the other commit and an old edit cannot overwrite a change', async ({
	page,
	context
}) => {
	const next = await context.newPage();
	await Promise.all([open(page), open(next)]);
	const hike = walk();
	const saved = value(await page.evaluate((data) => window.harness.library.save(data, null), hike));
	await next.waitForFunction(() => window.harness.changes() === 1);
	expect(value(await next.evaluate(() => window.harness.library.list()))).toEqual([saved]);
	const renamed = value(
		await next.evaluate(
			({ hike, revision }) => window.harness.library.save({ ...hike, title: 'Renamed' }, revision),
			{ hike, revision: saved.revision }
		)
	);
	await page.waitForFunction(() => window.harness.changes() === 2);
	expect(value(await page.evaluate(() => window.harness.library.list()))).toEqual([renamed]);
	expect(
		await page.evaluate((row) => window.harness.library.remove(row.id, row.revision), saved)
	).toEqual({ ok: false, problem: 'conflict' });
});

test('a version one save in another tab completes before migration', async ({ page, context }) => {
	const next = await context.newPage();
	await Promise.all([open(page), open(next)]);
	const hike = walk();
	await page.evaluate(
		(data) =>
			new Promise<void>((resolve, reject) => {
				const request = indexedDB.open(window.harness.databaseName, 1);
				request.onupgradeneeded = () =>
					request.result.createObjectStore('hikes', { keyPath: 'id' });
				request.onerror = () => reject(new Error('Cannot create v1'));
				request.onsuccess = () => {
					const db = request.result;
					db.onversionchange = () => {
						const tx = db.transaction('hikes', 'readwrite');
						tx.objectStore('hikes').put(data);
						db.close();
					};
					resolve();
				};
			}),
		hike
	);
	const result = await next.evaluate(() => window.harness.library.load('lake'));
	expect(value(result).hike).toEqual(hike);
});
