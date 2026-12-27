import { fill } from '../src/lib/general/catalog.ts';
import de from '../src/lib/general/catalogs/de.json' with { type: 'json' };
import en from '../src/lib/general/catalogs/en.json' with { type: 'json' };
import type { BrowserContext, Page } from '@playwright/test';
import type { PhotoPage } from '#lib/trails/published/publication.ts';
import { encodeCoordinates } from '#lib/hikes/polyline.ts';
import { jpeg } from '../src/community/offline.fixtures.ts';
import sample from '../src/community/reader/fixtures/detail.json' with { type: 'json' };
import { test, expect } from './support/app.ts';
import { mapSurface } from './support/map.ts';
import { violations } from './support/accessibility.ts';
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
	const field = page.getByRole('combobox', { name: en.searchCommunity });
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
	await page.getByRole('combobox', { name: en.searchCommunity }).fill('Orchard');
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

test('a visit from a public hike to the ordinary Trails list leaves the local preview', async ({
	context,
	page
}) => {
	const { requests } = await preview(context);
	await page.goto(address);
	await page.getByRole('button', { name: en.addHike }).click();
	await page.getByRole('link', { name: en.openHike }).click();
	await page.getByRole('link', { name: en.myHikes, exact: true }).click();
	await page.getByRole('link', { name: en.trails, exact: true }).click();
	await expect(page).toHaveURL((url) => url.pathname === '/' && !url.search);
	const field = page.getByRole('combobox', { name: en.searchAll });
	await field.click();
	await expect(field).toHaveAccessibleDescription(en.searchPrivacy);
	await expect(page.getByRole('button', { name: /Mühlenweg/ }).first()).toBeVisible();
	await expect(row(page)).toHaveCount(0);
	expect(requests.every((path) => path.startsWith('hikes/'))).toBe(true);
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

test('switching language keeps the published hike, report identity and local block list', async ({
	page,
	context
}) => {
	const { requests } = await preview(context);
	await page.goto('/?community');
	const field = page.getByRole('combobox', { name: en.searchCommunity });
	await expect(field).toHaveAccessibleDescription(en.communityPrivacy);
	await expect(pin(page)).toBeVisible();
	await page.getByText(/Language · English/).press('Enter');
	await page.getByRole('combobox', { name: en.language, exact: true }).selectOption('de');
	await expect(page.getByRole('button', { name: fill(de.publishedPin, { title }) })).toBeVisible();
	const translated = page.getByRole('combobox', { name: de.searchCommunity });
	await expect(translated).toHaveAccessibleDescription(de.communityPrivacy);
	await translated.fill('Orchard');
	await expect(translated).toHaveAccessibleDescription(de.communityPrivacy);
	await expect(
		page.getByRole('group', { name: de.publishedHikes }).getByRole('option')
	).toContainText(author);
	await translated.press('Enter');
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	await expect(page.getByText(note)).toBeVisible();
	await expect(page.getByText(de.missingHikeDate)).toBeVisible();
	const link = page.getByRole('link', { name: de.reportHike, exact: true });
	await expect(link).toHaveAttribute('href', /^mailto:/);
	const mail = new URL((await link.getAttribute('href')) ?? '');
	expect(mail.searchParams.get('subject')).toBe(de.reportSubject);
	expect(mail.searchParams.get('body')).toBe(fill(de.reportBody, { id: 'h-6f6c64' }));
	await page.getByRole('button', { name: de.blockAuthor, exact: true }).press('Enter');
	await expect(page.getByRole('heading', { name: de.authorBlocked })).toBeVisible();
	await page.getByText(fill(de.blockedAuthors, { count: 1 })).press('Enter');
	await page.getByRole('button', { name: fill(de.unblockAuthor, { name: author }) }).press('Enter');
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	expect(requests.filter((path) => path === 'hikes/old')).toHaveLength(1);
});

test('title search keeps results from the other source and announces each outage', async ({
	page,
	context
}) => {
	await preview(context);
	await page.goto('/?community');
	const field = page.getByRole('combobox', { name: en.searchCommunity });
	await page.route('**/api/search', (route) => route.fulfill({ status: 503 }));
	await field.fill('Orchard');
	await expect(page.getByText(en.searchUnavailable)).toBeVisible();
	await expect(page.getByRole('option', { name: /Orchard/ })).toBeVisible();
	await page.unroute('**/api/search');
	await page.route('**/api/search', (route) =>
		route.fulfill({
			json: { trails: [], places: [{ id: 'n1', kind: 'village', name: 'Village', ...point }] }
		})
	);
	await page.route('**/api/community/v1/search', (route) => route.fulfill({ status: 503 }));
	await field.fill('Village');
	await expect(page.getByText(en.missingPublished, { exact: false })).toBeVisible();
	await expect(page.getByRole('option', { name: /Village/ })).toBeVisible();
	await expect(page.getByRole('group', { name: en.publishedHikes })).toHaveCount(0);
});

test('only an explicitly confirmed numeric title reaches the published reader', async ({
	page,
	context
}) => {
	await page.clock.install();
	await preview(context);
	const searches: string[] = [];
	page.on('request', (request) => {
		if (request.url().endsWith('/search')) searches.push(request.postData() ?? '');
	});
	await page.route('**/api/community/v1/search', (route) =>
		route.fulfill({ json: { items: [{ ...sample.listing, title: '2026' }], next: null } })
	);
	await page.goto('/?community');
	const field = page.getByRole('combobox', { name: en.searchCommunity });
	const prompt = page.getByRole('option', { name: /Search published hikes/ });
	for (const value of ['4', '47', '47.63', '47.63, 12.95', '2026']) {
		await field.fill(value);
		await page.clock.fastForward(301);
	}
	await expect(prompt).toContainText('2026');
	expect(searches).toEqual([]);
	await field.press('Enter');
	await expect(page.getByRole('option', { name: /2026 Test/ })).toBeVisible();
	expect(searches.map((value) => JSON.parse(value) as unknown)).toEqual([
		{ title: '2026', limit: 5 }
	]);
	await field.fill('202');
	await expect(prompt).toContainText('202');
	await page.clock.fastForward(301);
	expect(searches).toHaveLength(1);
	await prompt.click();
	await field.fill('20.2, 1');
	await page.clock.fastForward(301);
	await expect(prompt).toHaveCount(0);
	await expect(page.getByRole('option', { name: /Show on map/ })).toBeVisible();
	expect(searches.every((value) => !value.includes('20.2'))).toBe(true);
});

test('typing after navigating the last results restores the field and notice on a short sheet', async ({
	page,
	context
}) => {
	await page.setViewportSize({ width: 320, height: 480 });
	await preview(context);
	const places = Array.from({ length: 5 }, (_, i) => ({
		...point,
		id: 'n' + String(i + 1),
		name: 'Hill ' + String(i),
		kind: 'village'
	}));
	await page.route('**/api/search', (route) => route.fulfill({ json: { trails: [], places } }));
	await page.goto('/?community');
	const field = page.getByRole('combobox', { name: en.searchCommunity });
	await field.fill('Hill');
	const results = page.getByRole('listbox', { name: en.searchResults });
	await expect(results.getByRole('option')).toHaveCount(6);
	for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
	const last = results.getByRole('option', { name: /Hill 4/ });
	await expect(last).toHaveAttribute('aria-selected', 'true');
	await expect(last).toBeInViewport({ ratio: 0.95 });
	await expect(field).toBeFocused();
	await page.keyboard.insertText('s');
	await expect(field).toHaveValue('Hills');
	await expect(field).toBeInViewport({ ratio: 0.95 });
	await expect(page.getByText(en.communityPrivacy)).toBeInViewport({ ratio: 0.95 });
	await last.click();
	await expect(page.getByRole('link', { name: en.startTrailHere })).toBeVisible();
});
