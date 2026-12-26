import { readFile } from 'node:fs/promises';
import { walk } from '#lib/library/library.fixtures.ts';
import { gpxDocument } from '#lib/hikes/gpx/gpx-writer.ts';
import { test, expect } from './support/app.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { pressLine } from './support/map.ts';

test('a map press opens a browser copy whose edits and original survive reload', async ({
	page
}) => {
	const hike = walk('private-file.gpx');
	const paths: string[] = [];
	page.on('request', (req) => {
		paths.push(req.url());
	});
	await savedHikes(page, [hike]);
	await expect(page.getByRole('listitem')).toHaveCount(1);
	await pressLine(page, 0.5);
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	await expect(page).toHaveURL(/\/hikes\/[a-f0-9-]{36}$/);
	expect(
		paths.filter(
			(url) => url.includes('/api/hikes/') || url.includes(hike.id) || url.includes('/hikes/')
		)
	).toEqual([]);
	const button = (name: string) => page.getByRole('button', { name, exact: true });
	await button('Rename').click();
	await page.getByRole('textbox', { name: 'Name' }).fill('North ridge');
	await button('Save').click();
	await expect(page.getByRole('heading', { name: 'North ridge' })).toBeVisible();
	await button('Edit Route').click();
	await button('Whole Route').click();
	await page.getByRole('menuitem', { name: 'Reverse' }).click();
	await button('Save Route').click();
	await expect(button('Revert to Original')).toBeVisible();
	await page.reload();
	await button('Revert to Original').click();
	await button('Revert').click();
	await expect(button('Revert to Original')).toHaveCount(0);
	const started = page.waitForEvent('download');
	await button('Download GPX').click();
	expect(await readFile(await (await started).path(), 'utf8')).toBe(
		gpxDocument({ ...hike, title: 'North ridge' })
	);
	await button('Delete').click();
	await expect(button('Undo Delete')).toBeFocused();
	await button('Undo Delete').press('Enter');
	await expect(page.getByRole('link', { name: /North ridge/ })).toBeVisible();
});

test('a selection follows the sort and downloads and deletes as a unit', async ({ page }) => {
	await savedHikes(page, [
		{ ...walk(), title: 'Ridge 10' },
		{ ...walk('two'), title: 'Ridge 2' }
	]);
	const checks = page.getByRole('checkbox');
	await checks.first().check();
	await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name');
	await expect(checks.first()).toHaveAccessibleName('Select Ridge 2');
	await expect(checks.last()).toBeChecked();
	await checks.first().press('Space');
	const started = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	expect((await started).suggestedFilename()).toBe('My Hikes.zip');
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toBeVisible();
	await page.getByRole('button', { name: 'Undo Delete' }).click();
	await expect(checks).toHaveCount(2);
	await expect(page.getByText('Hikes restored.')).toBeFocused();
});

test('a change in another tab blocks both a stale selection and a stale rename', async ({
	page,
	context
}) => {
	const hike = walk();
	await savedHikes(page, [hike, { ...walk('two'), title: 'Another' }]);
	const checks = page.getByRole('checkbox');
	await checks.first().check();
	await checks.last().check();
	const href = await page.getByRole('link', { name: /Thumsee/ }).getAttribute('href');
	if (!href) throw new Error('No saved hike address');
	const other = await context.newPage();
	await other.goto(href);
	await other.getByRole('button', { name: 'Notes', exact: true }).click();
	await other.getByRole('textbox', { name: 'Notes' }).fill('Lunch at the lake');
	await other.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(other.getByText('Lunch at the lake')).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('selection changed');
	await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
	await page.getByRole('button', { name: 'Clear Selection' }).click();
	await page.getByRole('link', { name: /Thumsee/ }).click();
	await page.getByRole('button', { name: 'Rename' }).click();
	await page.getByRole('textbox', { name: 'Name' }).fill('A new name');
	await other.getByRole('button', { name: 'Color', exact: true }).click();
	await other.getByLabel('Route color', { exact: true }).fill('#345678');
	await other.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(other.getByText('Changes saved.')).toBeVisible();
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Another tab changed');
	await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('A new name');
	await page.reload();
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	await expect(page.getByText('Lunch at the lake')).toBeVisible();
	await page.getByRole('button', { name: 'Color', exact: true }).click();
	await expect(page.getByLabel('Route color', { exact: true })).toHaveValue('#345678');
});
test('blocked storage has its own recovery path and never looks like an empty library', async ({
	page
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(window, 'indexedDB', {
			get() {
				throw new DOMException('Denied', 'SecurityError');
			}
		});
		Object.defineProperty(window, 'BroadcastChannel', { value: undefined });
	});
	await page.goto('/hikes');
	await expect(page.getByRole('alert')).toContainText('Check storage');
	await page.getByRole('button', { name: 'Try Again' }).click();
	await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toHaveCount(0);
});

test('a thousand saved hikes scroll to the last row and still open after sorting', async ({
	page
}) => {
	const route = Array.from({ length: 96 }, (_, i) => ({
		latitude: 44 + Math.sin(i / 15) / 50,
		longitude: 10 + i / 1000
	}));
	await savedHikes(page, [{ ...walk(), route, title: 'Footpath' }], 1000);
	const rows = page.getByRole('listitem');
	await expect(rows).toHaveCount(1000, { timeout: 15000 });
	await page.getByRole('combobox', { name: 'Sort by' }).selectOption('name');
	await expect(rows.last()).toContainText('Footpath 1000', { timeout: 15000 });
	const link = rows.last().getByRole('link');
	await link.scrollIntoViewIfNeeded();
	await expect(link).toBeInViewport();
	await link.press('Enter');
	await expect(page.getByRole('heading', { name: 'Footpath 1000' })).toBeVisible();
});

test('search finds a saved name, note or place before the network answers and opens offline', async ({
	page
}) => {
	const hike = walk('private-file.gpx');
	await savedHikes(page, [hike]);
	await expect(page.getByRole('listitem')).toHaveCount(1);
	const requests: string[] = [];
	await page.route('**/api/search', (r) => {
		const body = r.request().postDataJSON() as { q: string };
		requests.push(body.q);
		expect(Object.keys(body).sort()).toEqual(['near', 'q']);
		return r.abort('internetdisconnected');
	});
	const others: string[] = [];
	page.on('request', (req) => {
		const path = new URL(req.url()).pathname;
		if ((path.startsWith('/api/') && path !== '/api/search') || path.includes(hike.id))
			others.push(path);
	});
	await page.getByRole('link', { name: 'Home' }).click();
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await field.waitFor();
	await page.keyboard.press('/');
	const result = page
		.getByRole('group', { name: 'My Hikes' })
		.getByRole('option', { name: hike.title });
	for (const word of ['Thum', 'afternoon', 'parking']) {
		await field.fill(word);
		await expect(result).toBeVisible();
	}
	await expect(page.getByText(/couldn’t connect/)).toBeVisible();
	await expect(result).toBeVisible();
	expect(requests).toContain('parking');
	expect(requests.every((q) => ['Thum', 'afternoon', 'parking'].includes(q))).toBe(true);
	await field.press('ArrowDown');
	await expect(result).toHaveAttribute('aria-selected', 'true');
	await field.press('Enter');
	await expect(page.getByRole('heading', { name: hike.title })).toBeVisible();
	await expect(page).toHaveURL(/\/hikes\/[a-f0-9-]{36}$/);
	await expect(page.getByRole('region', { name: 'Weather' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Places Around Trail' }).press('Enter');
	await page
		.getByRole('region', { name: 'Find Places' })
		.getByRole('button', { name: /Knogel/ })
		.press('Enter');
	const card = page.getByRole('dialog', { name: 'Knogel' });
	await card.getByRole('button', { name: 'Add to GPX' }).press('Enter');
	await card.press('Escape');
	const pending = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).press('Enter');
	const text = await readFile(await (await pending).path(), 'utf8');
	expect(text).toContain('<name>Knogel</name>');
	expect(text.match(/<wpt /gu)).toHaveLength(3);
	expect(others).toEqual([]);
});
