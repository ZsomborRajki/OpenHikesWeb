import type { BrowserContext, Page } from '@playwright/test';
import type { PhotoPage } from '#lib/trails/published/publication.ts';
import { encodeCoordinates } from '#lib/hikes/polyline.ts';
import { jpeg } from '../src/community/offline.fixtures.ts';
import sample from '../src/community/reader/fixtures/detail.json' with { type: 'json' };
import { test, expect } from './support/app.ts';
import { mapSurface } from './support/map.ts';
import { violations } from './support/axe.ts';
import { answerDayHikes } from './support/tiles.ts';

const title = 'Orchard <b>walk</b>';
const author = 'Alex <i>Hill</i>';
const point = { latitude: 49.3, longitude: 8.31 };
const note = '<img src="https://example.invalid/x">';
const address = '/community/h-6f6c64';
const row = (page: Page) => page.getByRole('listitem').getByRole('button', { name: /Orchard/ });
const pin = (page: Page) => page.getByRole('button', { name: /Published hike: Orchard/ });

async function preview(context: BrowserContext) {
	const listing = { ...sample.listing, ...point, title, authorName: author };
	const route = [point, { ...point, latitude: 49.31 }];
	const places = [{ ...point, name: '<b>Spring</b>', kind: 'water', note: '<a>Water</a>' }];
	const document = {
		...sample.document,
		title,
		sharedBy: author,
		notes: note,
		places,
		line: { ...sample.document.line, points: encodeCoordinates(route, 1e6) }
	};
	const image = await jpeg(32);
	const stage: { removed: boolean; photos: PhotoPage } = { removed: false, photos: sample.photos };
	const requests: string[] = [];
	await context.route('**/api/search', (r) => r.fulfill({ json: { trails: [], places: [] } }));
	await context.route('**/api/community/v1/**', async (r) => {
		const request = r.request();
		const body = request.postData();
		const path = request.url().split('/api/community/v1/')[1] ?? '';
		requests.push(path + (body ?? ''));
		if (stage.removed) return r.fulfill({ status: 404 });
		if (path === 'near' || path === 'search')
			return r.fulfill({ json: { items: [listing], next: null } });
		if (path === 'outlines')
			return r.fulfill({ json: { items: [{ id: listing.id, outline: route }] } });
		if (path === 'hikes/old')
			return r.fulfill({ json: { listing, document, photos: stage.photos } });
		if (path.startsWith('photos/')) return r.fulfill({ contentType: 'image/jpeg', body: image });
		return r.fulfill({ status: 404 });
	});
	return { stage, requests };
}

test('published hikes lead the page and open as plain text with a local save and an email draft', async ({
	page,
	context
}) => {
	const { stage, requests } = await preview(context);
	await page.goto('/?community');
	await expect(row(page)).toBeVisible();
	await expect(page.getByRole('listitem').first()).toContainText(title);
	await expect(page.getByRole('button', { name: /Mühlenweg/ }).first()).toBeVisible();
	await expect(page.getByRole('link', { name: /Report/ })).toHaveCount(0);
	await expect(pin(page)).toBeVisible();
	expect(await violations(page)).toEqual([]);
	await row(page).press('Enter');
	await expect(page).toHaveURL(new RegExp(address + '$'));
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await expect(page.getByText('Shared by ' + author)).toBeVisible();
	await expect(page.getByText(note)).toBeVisible();
	await expect(page.getByText('<a>Water</a>', { exact: false })).toBeVisible();
	await expect(page.getByText(/0001-01-01|1901/)).toHaveCount(0);
	expect(requests.filter((path) => path.startsWith('photos/'))).toEqual([]);
	await page.getByRole('button', { name: /Show Photos by Guest/ }).click();
	await expect(page.getByRole('img', { name: 'Photo 1 by Guest' })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Report Hike' })).toHaveAttribute(
		'href',
		/^mailto:.*h-6f6c64/
	);
	await page.getByRole('button', { name: 'Block Guest' }).click();
	await expect(page.getByRole('img', { name: 'Photo 1 by Guest' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Add to My Hikes' }).click();
	await expect(page.getByRole('link', { name: 'Open in My Hikes' })).toBeVisible();
	expect(await violations(page)).toEqual([]);
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(row(page)).toBeFocused();
	await pin(page).press('Enter');
	await expect(page.getByRole('link', { name: 'Open in My Hikes' })).toBeVisible();
	await page.goBack();
	await expect(mapSurface(page)).toBeFocused();
	await pin(page).press('Enter');
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	stage.removed = true;
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Hike Not Found' })).toBeVisible();
	expect(requests.join('')).not.toContain('authorID');
});

test('filters still narrow both lists after returning from a published hike', async ({
	context,
	page
}) => {
	await preview(context);
	await page.goto('/?community');
	const way = page
		.getByRole('listitem')
		.getByRole('button', { name: /Mühlenweg/ })
		.first();
	await expect(way).toBeVisible();
	await row(page).press('Enter');
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await page.goBack();
	await expect(row(page)).toBeFocused();
	await expect(way).toBeVisible();
	await page.getByText('Filter and Sort', { exact: true }).press('Enter');
	await page.getByLabel('Maximum (km)').fill('0');
	await page.getByRole('button', { name: 'Apply' }).press('Enter');
	await expect(page).toHaveURL(/\/\?community#search=.*&max=0/);
	await expect(row(page)).toHaveCount(0);
	await expect(way).toHaveCount(0);
	await expect(pin(page)).toHaveCount(0);
});

test('blocking in another tab removes the author from live search, list and map until unblocked', async ({
	context,
	page
}) => {
	const { requests } = await preview(context);
	await page.goto('/?community');
	const field = page.getByRole('combobox');
	await field.fill('49.3, 8.31');
	await expect(page.getByRole('option', { name: /Show on map/ })).toBeVisible();
	await field.fill('Orchard');
	const group = page.getByRole('group', { name: 'Published Hikes' });
	await expect(group.getByRole('option')).toContainText(title);
	await field.press('Enter');
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await page.goBack();
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('Orchard');
	await field.press('End');
	await field.press('Space');
	await expect(group).toBeVisible();
	const other = await context.newPage();
	await other.goto(address);
	await other.getByRole('button', { name: 'Block Author' }).click();
	await expect(other.getByRole('heading', { name: 'Author Blocked' })).toBeVisible();
	await expect(group).toHaveCount(0);
	await expect(row(page)).toHaveCount(0);
	await expect(pin(page)).toHaveCount(0);
	await other.getByText('Blocked Authors (1)').click();
	await other.getByRole('button', { name: /Unblock Alex/ }).click();
	await expect(group.getByRole('option')).toContainText(title);
	await other.getByRole('button', { name: 'Block Author' }).click();
	await expect(group).toHaveCount(0);
	await page.reload();
	await page.getByText('Blocked Authors (1)').click();
	await page.getByRole('button', { name: /Unblock Alex/ }).click();
	await expect(row(page)).toBeVisible();
	await expect(pin(page)).toBeVisible();
	expect(
		requests.filter((path) => path.startsWith('search')).every((q) => q.includes('Orchard'))
	).toBe(true);
});

test('an active title search resumes after block storage recovers', async ({ context, page }) => {
	await preview(context);
	const other = await context.newPage();
	await other.goto('/?community');
	await other.evaluate(() => localStorage.setItem('openhikes.blocked.broken', 'invalid'));
	await page.goto('/?community');
	await expect(page.getByText(/couldn’t read your blocked authors/)).toBeVisible();
	await page.getByRole('combobox').fill('Orchard');
	await expect(page.getByText(/No matches. Try another name/)).toBeVisible();
	await other.evaluate(() => localStorage.removeItem('openhikes.blocked.broken'));
	await expect(
		page.getByRole('group', { name: 'Published Hikes' }).getByRole('option')
	).toContainText(title);
});
test('published hikes survive a failed waymarked search', async ({ context, page }) => {
	await preview(context);
	await answerDayHikes(page, 'fail');
	await page.goto('/trails?community');
	await expect(page.getByText(/couldn’t search for waymarked trails/)).toBeVisible();
	await expect(row(page)).toBeVisible();
});

test('waymarked trails survive community outages and normal browsing never asks', async ({
	context,
	page
}) => {
	const { requests } = await preview(context);
	await page.goto('/');
	const way = page.getByRole('button', { name: /Mühlenweg/ }).first();
	await expect(way).toBeVisible();
	expect(requests).toEqual([]);
	await page.route('**/api/community/v1/near', (r) => r.fulfill({ status: 503 }));
	await page.goto('/?community');
	await expect(page.getByText(/couldn’t search published hikes/)).toBeVisible();
	await expect(way).toBeVisible();
	await page.unroute('**/api/community/v1/near');
	await page.getByRole('button', { name: 'Retry Published Hikes' }).click();
	await expect(row(page)).toBeVisible();
});

test('preview survives direct detail, area changes and list reload', async ({ context, page }) => {
	await preview(context);
	await page.goto(address);
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await page.getByRole('link', { name: 'Trails', exact: true }).click();
	await expect(row(page)).toBeVisible();
	await mapSurface(page).press('ArrowRight');
	await page.getByRole('button', { name: 'Search This Area' }).click();
	await expect(page).toHaveURL(/\/\?community#search=/);
	await page.reload();
	await expect(row(page)).toBeVisible();
});
test('a roll of 720 photos loads just the selected visible slot and releases it on close', async ({
	context,
	page
}) => {
	const { stage, requests } = await preview(context);
	const first = sample.photos.items[0];
	if (!first) throw new Error('Empty fixture');
	stage.photos = {
		next: null,
		items: Array.from({ length: 20 }, (_, i) => ({
			...first,
			id: 'set' + String(i),
			authorName: 'Guest ' + String(i),
			photos: Array.from({ length: 36 }, () => ({ coordinate: null }))
		}))
	};
	await page.goto(address);
	const photos = () => requests.filter((path) => path.startsWith('photos/'));
	await expect(page.getByRole('button', { name: /Show Photos by Guest/ })).toHaveCount(20);
	expect(photos()).toEqual([]);
	await page.getByRole('button', { name: /Show Photos by Guest 0 / }).click();
	const image = page.getByRole('img', { name: 'Photo 1 by Guest 0' });
	await expect(image).toBeVisible();
	expect(photos()).toEqual(['photos/set0/0/320']);
	await page.getByRole('button', { name: 'Next Photo' }).click();
	await expect(page.getByRole('img', { name: 'Photo 2 by Guest 0' })).toBeVisible();
	expect(photos().at(-1)).toBe('photos/set0/1/320');
	await page.getByRole('button', { name: 'Larger Photo' }).click();
	await expect.poll(() => photos().at(-1)).toBe('photos/set0/1/1280');
	await page.getByRole('button', { name: /Hide Photos by Guest 0 / }).click();
	await expect(page.getByRole('img', { name: /Photo .* by Guest/ })).toHaveCount(0);
});

for (const list of [
	'/?community',
	'/trails?community',
	'/trails?community#search=49.22,8.21,49.38,8.41,49.3,8.31'
]) {
	test(
		'Back and Forward restore the published companion row and its search on ' + list,
		async ({ context, page, isMobile }) => {
			test.skip(isMobile, 'The comparison column needs a wide window.');
			await page.setViewportSize({ width: 1680, height: 960 });
			await preview(context);
			await page.goto(list);
			await expect(row(page)).toBeVisible();
			const way = page.getByRole('button', { name: /Mühlenweg/ }).first();
			await way.press('Enter');
			const panel = page.getByRole('complementary', { name: 'Trail results' });
			const launched = panel.getByRole('button', { name: /Orchard/ });
			await expect(launched).toBeVisible();
			await launched.press('Enter');
			await expect(page.getByRole('heading', { name: title })).toBeVisible();
			await page.goBack();
			await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
			await expect(launched).toBeFocused();
			await page.goForward();
			await expect(page.getByRole('heading', { name: title })).toBeVisible();
			await page.goBack();
			await expect(launched).toBeFocused();
			await page.goBack();
			await expect(page).toHaveURL(list);
			await expect(row(page)).toBeVisible();
			await expect(way).toBeVisible();
		}
	);
}

test('Trails from a saved companion hike returns to the list beneath the detail', async ({
	context,
	page,
	isMobile
}) => {
	test.skip(isMobile, 'The comparison column needs a wide window.');
	await page.setViewportSize({ width: 1680, height: 960 });
	await preview(context);
	const list = '/trails?community#search=49.22,8.21,49.38,8.41,49.3,8.31';
	await page.goto(list);
	await page
		.getByRole('button', { name: /Mühlenweg/ })
		.first()
		.press('Enter');
	const panel = page.getByRole('complementary', { name: 'Trail results' });
	await panel.getByRole('button', { name: /Orchard/ }).press('Enter');
	await page.getByRole('button', { name: 'Add to My Hikes' }).click();
	await page.getByRole('link', { name: 'Open in My Hikes' }).press('Enter');
	await page.getByRole('link', { name: 'My Hikes', exact: true }).press('Enter');
	await page.getByRole('link', { name: 'Trails', exact: true }).press('Enter');
	await expect(page).toHaveURL(list);
	await expect(row(page)).toBeVisible();
	await expect(panel).toHaveCount(0);
});

test('Back after reloading the saved copy reopens the local published reader and list', async ({
	context,
	page
}) => {
	await preview(context);
	await page.goto('/?community');
	await row(page).press('Enter');
	await page.getByRole('button', { name: 'Add to My Hikes' }).click();
	await page.getByRole('link', { name: 'Open in My Hikes' }).click();
	await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Report Hike' })).toBeVisible();
	await page.goBack();
	await expect(row(page)).toBeVisible();
});
