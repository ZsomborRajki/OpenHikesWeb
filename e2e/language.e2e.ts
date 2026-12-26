import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { fill, LANGUAGES, type Catalog } from '../src/lib/general/catalog.ts';
import en from '../src/lib/general/catalogs/en.json' with { type: 'json' };
import de from '../src/lib/general/catalogs/de.json' with { type: 'json' };
import ja from '../src/lib/general/catalogs/ja.json' with { type: 'json' };
import { expect, openHike, test, WALK } from './support/app.ts';
import { chooseFile, loopFile, driveThenWalk } from './support/files.ts';

import { violations } from './support/accessibility.ts';

const drawing = '/make#1..opsg7CojpxY4-Jn1e3-JnlS';

async function fitsPanel(page: Page) {
	const panel = page.locator('#screen-panel');
	await expect(panel).toBeVisible();
	expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
}

async function picker(page: Page) {
	await page.getByText(/Language · English/).press('Enter');
	return page.getByRole('combobox', { name: en.language, exact: true });
}

test('loads only the requested language and preserves the choice across navigation until reload', async ({
	page
}) => {
	const reads: string[] = [];
	page.on('request', (r) => {
		const found = /\/assets\/([\w-]+)\.[\w-]+\.json$/.exec(r.url());
		if (found?.[1]) reads.push(found[1]);
	});
	await openHike(page);
	const url = page.url();
	const languages = await picker(page);
	await expect(languages.getByRole('option')).toHaveCount(20);
	await languages.selectOption('de');
	await expect(page.locator('html')).toHaveAttribute('lang', 'de');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(WALK.title);
	await expect(page.getByRole('img', { name: de.startAndFinish })).toBeVisible();
	await expect(page.getByRole('definition').first()).toHaveText(/5,3\s*km/);
	expect(page.url()).toBe(url);
	expect(reads).toEqual(['en', 'de']);
	await page.getByRole('link', { name: de.editRoute }).press('Enter');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(de.editRoute);
	await expect(page.getByRole('slider', { name: de.endRoute })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.editRoute);
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.getByRole('slider', { name: en.endRoute })).toHaveAttribute(
		'aria-valuetext',
		'5.3 kilometres'
	);
});

test('a blank download name uses the localized title shown for an unnamed GPX', async ({
	page
}) => {
	await page.goto('/edit');
	await chooseFile(page, {
		name: '.gpx',
		mimeType: 'application/gpx+xml',
		text: '<gpx><trk><trkseg><trkpt lat="47" lon="11"/><trkpt lat="47" lon="11.01"/></trkseg></trk></gpx>'
	});
	await expect(page.getByRole('button', { name: en.downloadGpx })).toBeVisible();
	await (await picker(page)).selectOption('de');
	await page.getByRole('button', { name: de.downloadGpx }).click();
	const dialog = page.getByRole('dialog');
	const name = dialog.getByRole('textbox', { name: de.name });
	await expect(name).toHaveAttribute('placeholder', de.hike);
	await name.fill('   ');
	const pending = page.waitForEvent('download');
	await dialog.getByRole('button', { name: de.download, exact: true }).click();
	const file = await pending;
	expect(file.suggestedFilename()).toBe(de.hike + '.gpx');
	const xml = readFileSync(await file.path(), 'utf8');
	expect(xml.match(/<name>[^<]+<\/name>/gu)).toEqual(
		Array<string>(2).fill(`<name>${de.hike}</name>`)
	);
});

test('only unnamed tracks take their number from the display locale', async ({ page }) => {
	await page.addInitScript(() =>
		Object.defineProperty(navigator, 'languages', { value: ['en-US-u-nu-arab'] })
	);
	await page.goto('/edit');
	const leg = '<trkseg><trkpt lat="47" lon="11"/><trkpt lat="47" lon="11.01"/></trkseg>';
	await chooseFile(page, {
		name: 'walks.gpx',
		mimeType: 'application/gpx+xml',
		text: `<gpx><trk>${leg}</trk><trk><name>Trip 2</name>${leg}</trk></gpx>`
	});
	const tracks = page.getByRole('combobox', { name: en.track, exact: true });
	await expect(tracks.getByRole('option')).toHaveText(['Track ١', 'Trip 2']);
});

test('a failed catalog request and a retry leave the local edit and Undo in place', async ({
	page
}) => {
	await page.route('**/assets/ja.*.json', (r) => r.abort(), { times: 1 });
	await page.goto('/edit');
	await chooseFile(page, await loopFile());
	const end = page.getByRole('slider', { name: en.endRoute });
	const initial = await end.getAttribute('aria-valuenow');
	await end.press('PageDown');
	const edited = await end.getAttribute('aria-valuenow');
	expect(edited).not.toBe(initial);
	const languages = await picker(page);
	await languages.selectOption('ja');
	await expect(page.getByRole('alert')).toContainText(en.languageFailed);
	await expect(languages).toHaveValue('auto');
	await expect(end).toHaveAttribute('aria-valuenow', String(edited));
	await page.getByRole('button', { name: en.tryAgain }).press('Enter');
	await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
	await expect(page.getByRole('combobox', { name: ja.language, exact: true })).toBeFocused();
	await expect(page.getByRole('slider', { name: ja.endRoute })).toHaveAttribute(
		'aria-valuenow',
		String(edited)
	);
	await page.getByRole('button', { name: ja.undo, exact: true }).press('Enter');
	await expect(page.getByRole('slider', { name: ja.endRoute })).toHaveAttribute(
		'aria-valuenow',
		String(initial)
	);
	await expect(page.getByText('thumsee-loop.gpx', { exact: false })).toBeVisible();
});

test.describe('a Japanese browser', () => {
	test.use({ locale: 'ja-JP' });
	test('can reopen the same drawing when neither catalog nor the fallback module loads', async ({
		page
	}) => {
		await page.route('**/assets/ja.*.json', (r) => r.abort(), { times: 1 });
		await page.route(
			'**/assets/en.*.json',
			async (r) => {
				await page.route('**/chunks/*.js', (chunk) => chunk.abort(), { times: 1 });
				await r.abort();
			},
			{ times: 1 }
		);
		await page.goto(drawing);
		await expect(page.getByRole('alert')).toHaveText(en.languageFailed);
		const url = page.url();
		await page.getByRole('button', { name: en.tryAgain }).press('Enter');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(ja.newTrail);
		await expect(page.getByRole('button', { name: ja.downloadGpx })).toBeEnabled();
		expect(page.url()).toBe(url);
	});
	test('falls back to English if the first catalog is unavailable', async ({ page }) => {
		await page.route('**/assets/ja.*.json', (r) => r.fulfill({ json: { ...ja, newTrail: null } }), {
			times: 1
		});
		await page.goto('/make');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.newTrail);
		await page.getByRole('alert').getByRole('button', { name: en.tryAgain }).press('Enter');
		await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
		await expect(page.getByRole('combobox', { name: ja.language, exact: true })).toBeFocused();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(ja.newTrail);
	});
});

test('the language picker can show every language without widening the panel or replacing a drawing', async ({
	page
}) => {
	await page.goto(drawing);
	await expect(page.getByRole('button', { name: 'Stop 1, Start' })).toBeVisible();
	const original = page.url();
	await picker(page);
	let label = en.language;
	for (const tag of Object.keys(LANGUAGES)) {
		const path = join(import.meta.dirname, '../src/lib/general/catalogs/', tag + '.json');
		const words = JSON.parse(readFileSync(path, 'utf8')) as Catalog;
		await page.getByRole('combobox', { name: label, exact: true }).selectOption(tag);
		await expect(page.locator('html')).toHaveAttribute('lang', tag);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(words.newTrail);
		await expect(page.getByRole('region', { name: words.sketchMap })).toBeVisible();
		await expect(page.getByRole('button', { name: words.downloadGpx })).toBeEnabled();
		const first = fill(words.stopNumber, { number: 1 });
		await expect(
			page.getByRole('button', { name: first + ', ' + words.start, exact: true })
		).toBeVisible();
		await fitsPanel(page);
		label = words.language;
	}
	expect(page.url()).toBe(original);

	await page.reload();
	await expect(page.locator('html')).toHaveAttribute('lang', 'en');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.newTrail);
	await expect(page.getByRole('button', { name: 'Stop 1, Start' })).toBeVisible();
	expect(page.url()).toBe(original);
});

for (const [locale, words] of [
	['de-DE', de],
	['ja-JP', ja]
] as const) {
	test.describe(locale, () => {
		test.use({ locale });
		async function audit(page: Page) {
			await expect(page.locator('html')).toHaveAttribute('lang', locale.slice(0, 2));
			await fitsPanel(page);
			expect(await violations(page)).toEqual([]);
		}

		test('My Hikes keeps the original title and opens its tools in the browser language', async ({
			page
		}) => {
			await openHike(page);
			const add = page.getByRole('button', { name: words.addHike, exact: true });
			await expect(add).toBeEnabled();
			await add.press('Enter');
			await page.getByRole('link', { name: words.openHike, exact: true }).press('Enter');
			await expect(page.getByRole('heading', { level: 1 })).toHaveText(WALK.title);
			await expect(page.getByRole('button', { name: words.rename, exact: true })).toBeVisible();
			await audit(page);
			await page.getByRole('link', { name: words.myHikes, exact: true }).press('Enter');
			const filter = page.getByRole('searchbox', { name: words.filterHikes });
			await filter.fill(WALK.title);
			const select = page.getByRole('checkbox', {
				name: fill(words.selectHike, { name: WALK.title }),
				exact: true
			});
			await select.press('Space');
			await expect(select).toBeChecked();
			await audit(page);
			await page.getByRole('link', { name: words.makeTrail, exact: true }).press('Enter');
			await page.getByRole('button', { name: words.myHikes, exact: true }).press('Enter');
			await expect(filter).toHaveValue(WALK.title);
			await expect(select).toBeChecked();
		});

		test('bulk import, totals, history and the private sharing dialog fit and pass axe', async ({
			page
		}) => {
			await page.clock.setFixedTime(new Date('2026-09-10T00:00:00Z'));
			await page.goto('/hikes');
			await chooseFile(page, driveThenWalk(), words.importFiles);
			await expect(page.getByText(words.importComplete, { exact: false })).toBeVisible();
			const lock = page.getByLabel(words.backupLockLabel);
			await expect(lock).toBeVisible();
			await expect(lock).toHaveAccessibleDescription(words.backupLockHint);
			await audit(page);
			await page.getByRole('link', { name: words.totals, exact: true }).click();
			const chart = page.getByRole('slider', { name: words.monthlyDistance });
			await chart.press('Home');
			const january = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(
				new Date(2026, 0, 10)
			);
			expect(await chart.getAttribute('aria-valuetext')).toContain(january);
			await page.getByText(words.monthlyDistances, { exact: true }).click();
			await audit(page);
			const longest = page.getByRole('link', { name: words.longest });
			await expect(longest).toHaveAttribute('href', /from=totals&record=Longest$/);
			await longest.click();
			await expect(page.getByRole('button', { name: words.mapKeep })).toBeVisible();
			await page.getByRole('button', { name: words.shareLink, exact: true }).click();
			await expect(page.getByRole('dialog', { name: words.shareLink })).toBeVisible();
			await page.getByLabel(words.creditName, { exact: true }).fill('🇭🇺'.repeat(33));
			await page.getByRole('button', { name: words.createLink, exact: true }).press('Enter');
			await expect(page.getByText(words.linkCreditLimit, { exact: true })).toBeFocused();
			await audit(page);
			await page
				.getByRole('dialog')
				.getByRole('button', { name: words.close, exact: true })
				.click();
			await page.getByRole('link', { name: words.totals, exact: true }).click();
			await expect(longest).toBeFocused();
			await page.getByRole('link', { name: words.myHikes, exact: true }).click();
			await page.getByRole('link', { name: words.history, exact: true }).click();
			await expect(page.getByRole('link', { name: /drive-then-walk/ })).toBeVisible();
			await audit(page);
		});
		test('the shared hike, chart and editor fit and pass axe', async ({ page }) => {
			await openHike(page);
			await expect(page.getByRole('slider', { name: words.chartHike })).toBeVisible();
			await audit(page);
			await page.getByRole('link', { name: words.editRoute }).press('Enter');
			await expect(page.getByRole('slider', { name: words.startRoute })).toBeVisible();
			await audit(page);
		});

		for (const [url, title] of [
			['/', words.trails],
			[drawing, words.newTrail],
			['/edit', words.editFile]
		] as const) {
			test(url + ' fits and passes axe', async ({ page }) => {
				await page.goto(url);
				await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
				await expect(page.getByRole('region', { name: words.map, exact: true })).toBeVisible();
				if (url === drawing)
					await expect(page.getByRole('button', { name: words.downloadGpx })).toBeEnabled();
				await audit(page);
			});
		}
	});
}
