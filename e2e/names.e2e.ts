import { expect, test } from './support/app.ts';
import { hikeLine, mapSurface, pin, stop } from './support/map.ts';
import { readDraftFragment } from '../src/lib/maker/draft-link.ts';
import en from '../src/lib/general/catalogs/en.json' with { type: 'json' };

const town = { name: 'Haßloch', kind: 'town', id: 'n42', latitude: 49.3, longitude: 8.31 };
const trail = { ...town, name: 'Mühlenweg', kind: 'trail', id: 'r29768', relationId: 29768 };
const names = { places: [town], trails: [trail] };

test('typing again on a short sheet brings the field and the search notice back into view', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const places = Array.from({ length: 5 }, (_, i) => ({
		...town,
		id: 'n' + String(i + 1),
		name: 'Hill ' + String(i)
	}));
	await page.route('**/api/search', (route) => route.fulfill({ json: { trails: [], places } }));
	await page.goto('/');
	const field = page.getByRole('combobox', { name: en.searchAll });
	await field.fill('Hill');
	const results = page.getByRole('listbox', { name: en.searchResults });
	await expect(results.getByRole('option')).toHaveCount(5);
	for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
	const last = results.getByRole('option', { name: /Hill 4/ });
	await expect(last).toHaveAttribute('aria-selected', 'true');
	await expect(last).toBeInViewport({ ratio: 0.95 });
	await expect(field).toBeFocused();
	await page.keyboard.insertText('s');
	await expect(field).toHaveValue('Hills');
	await expect(field).toBeInViewport({ ratio: 0.95 });
	await expect(page.getByText(en.searchPrivacy)).toBeInViewport({ ratio: 0.95 });
	await last.click();
	await expect(page.getByRole('link', { name: en.startTrailHere })).toBeVisible();
});

test('a keyboard search opens a town, then a nearby trail, and Back returns to the list', async ({
	page
}) => {
	await page.route('**/api/search', (r) => r.fulfill({ json: names }));
	await page.goto('/');
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await expect(field).toBeVisible();
	await page.keyboard.press('/');
	await expect(field).toBeFocused();
	const sent = page.waitForRequest('**/api/search');
	await page.keyboard.insertText('Hass');
	const request = await sent;
	expect(request.method()).toBe('POST');
	expect(request.headers()['content-type']).toBe('application/json');
	expect(request.headers().referer).toBeUndefined();
	expect(request.headers().cookie).toBeUndefined();
	const body = request.postDataJSON() as {
		q: string;
		near: { latitude: number; longitude: number };
	};
	expect(body.q).toBe('Hass');
	expect(Number.isInteger(body.near.latitude * 10)).toBe(true);
	expect(Number.isInteger(body.near.longitude * 10)).toBe(true);
	await expect(page.getByRole('group', { name: 'Places', exact: true })).toBeVisible();
	await field.press('ArrowDown');
	await expect(page.getByRole('listbox').getByRole('option', { selected: true })).toContainText(
		'Mühlenweg'
	);
	await field.press('ArrowDown');
	const active = page.getByRole('listbox').getByRole('option', { selected: true });
	await expect(active).toContainText('Haßloch');
	await expect(field).toHaveAttribute(
		'aria-activedescendant',
		(await active.getAttribute('id')) ?? ''
	);
	await page.keyboard.press('Enter');
	await expect(pin(page, 'Haßloch')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search This Area' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/#search=/);
	const first = page.getByRole('listitem').first().getByRole('button');
	await expect(first).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/#\d+@/);
	await page.goBack();
	await expect(first).toBeFocused();
});

test('coordinates stay local, place a pin and start a draft at that point', async ({ page }) => {
	let requests = 0;
	await page.route('**/api/search', (r) => {
		requests++;
		return r.abort();
	});
	await page.goto('/trails');
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await field.fill('91, 13');
	await expect(page.getByText('Those coordinates are outside the map.')).toBeVisible();
	await field.fill('47.63, 12.95');
	await page
		.getByRole('listbox')
		.getByRole('option', { name: /Show on map/ })
		.click();
	await expect(pin(page, '47.63, 12.95')).toBeVisible();
	await page.getByRole('link', { name: 'Start a Trail Here' }).click();
	await expect(stop(page, 'Stop 1, Start')).toBeVisible();
	expect(readDraftFragment(new URL(page.url()).hash)).toMatchObject({
		ok: true,
		link: { stops: [{ latitude: 47.63, longitude: 12.95 }] }
	});
	expect(requests).toBe(0);
});

test('changing the question cancels the last request and Escape dismisses the result', async ({
	page
}) => {
	// Simulate a reader that ignores cancellation, including during body decoding.
	await page.addInitScript(() => {
		const send = window.fetch.bind(window);
		window.fetch = async (url, options) => {
			if (
				url !== '/api/search' ||
				typeof options?.body !== 'string' ||
				!options.body.includes('Old')
			)
				return send(url, options);
			const key = options.body.includes('Failure') ? 'failure' : 'success';
			const root = document.documentElement;
			root.dataset[key] = 'asked';
			options.signal?.addEventListener('abort', () => {
				root.dataset[key] = 'cancelled';
			});
			await new Promise<boolean>((resolve) =>
				window.addEventListener('release', () => resolve(true), { once: true })
			);
			root.dataset[key] = 'finished';
			if (key === 'failure') throw new Error('offline');
			return Response.json({ places: [], trails: [] });
		};
	});
	await page.route('**/api/search', (r) => r.fulfill({ json: names }));
	await page.goto('/trails');
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	const root = page.locator('html');
	await field.fill('Old');
	await expect(root).toHaveAttribute('data-success', 'asked');
	await field.fill('Old Failure');
	await expect(root).toHaveAttribute('data-success', 'cancelled');
	await expect(root).toHaveAttribute('data-failure', 'asked');
	await field.fill('New');
	await expect(root).toHaveAttribute('data-failure', 'cancelled');
	await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(2);
	await page.evaluate(() => window.dispatchEvent(new Event('release')));
	await expect(root).toHaveAttribute('data-failure', 'finished');
	await expect(root).toHaveAttribute('data-success', 'finished');
	await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(2);
	await field.press('Escape');
	await expect(field).toHaveAttribute('aria-expanded', 'false');
	await field.fill('Mühle');
	await page
		.getByRole('listbox')
		.getByRole('option', { name: /Mühlenweg/ })
		.click();
	await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(field).toHaveValue('');
});

test('no matches, a network failure and a busy service give different advice', async ({ page }) => {
	await page.route('**/api/search', (r) => {
		const q = r.request().postData();
		if (q?.includes('Busy')) return r.fulfill({ status: 429 });
		if (q?.includes('Offline')) return r.abort();
		return r.fulfill({ json: { places: [], trails: [] } });
	});
	await page.goto('/');
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await field.fill('Busy');
	await expect(page.getByText(/Too many searches/)).toBeVisible();
	await field.fill('Offline');
	await expect(page.getByText(/couldn’t connect/)).toBeVisible();
	await field.fill('Nothing');
	await expect(page.getByText(/No matches/)).toBeVisible();
});

test('searching the same place after panning refocuses the list and recenters the map', async ({
	page
}) => {
	await page.route('**/api/search', (r) => r.fulfill({ json: { places: [town], trails: [] } }));
	await page.goto('/trails');
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	const first = page.getByRole('listitem').first().getByRole('button');
	async function find() {
		const next = page.waitForRequest('**/api/search');
		await field.fill('Hass');
		await expect(page.getByRole('listbox').getByRole('option')).toBeVisible();
		const body = (await next).postDataJSON() as { near: { longitude: number } };
		return body.near.longitude;
	}
	async function select() {
		await page.keyboard.press('Enter');
		await expect(pin(page, 'Haßloch')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Search This Area' })).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(first).toBeFocused();
	}
	await expect(first).toBeVisible();
	await find();
	await select();
	const link = page.url();
	for (let i = 0; i < 5; i++) await mapSurface(page).press('ArrowRight');
	expect(await find()).not.toBe(8.3);
	await select();
	await expect(page).toHaveURL(link);
	expect(await find()).toBe(8.3);
});

for (const path of ['/', '/trails#search=49.22,8.21,49.38,8.41,49.3,8.31&sort=name'])
	test(
		'a trail found by name keeps its list through a detail reload from ' + path,
		async ({ page }) => {
			await page.route('**/api/search', (r) => r.fulfill({ json: names }));
			await page.goto(path);
			const rows = page.getByRole('listitem');
			await expect(rows.first()).toBeVisible();
			const original = await rows.allTextContents();
			const link = page.url();
			await page
				.getByRole('combobox', { name: 'Search My Hikes, trails and places' })
				.fill('Mühle');
			await page
				.getByRole('listbox')
				.getByRole('option', { name: /Mühlenweg/ })
				.click();
			await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
			await page.reload();
			await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
			await expect(page).toHaveURL(link);
			await expect(rows).toHaveText(original);
			await page.goForward();
			await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
		}
	);

test('a long selected name fits the panel and leaves the actions reachable', async ({ page }) => {
	const name =
		'Taumatawhakatangihangakoauauotamateaturipukakapikimaungahoronukupokaiwhenuakitanatahu';
	await page.route('**/api/search', (r) =>
		r.fulfill({ json: { places: [{ ...town, kind: 'peak', name }], trails: [] } })
	);
	await page.goto('/');
	await page.getByRole('combobox', { name: 'Search My Hikes, trails and places' }).fill('Taumata');
	await page.getByRole('listbox').getByRole('option').click();
	await expect(page.getByRole('button', { name: 'Search This Area' })).toBeFocused();
	const label = page.getByRole('main').getByText(name, { exact: true });
	expect(
		await label.evaluate((node) => {
			for (let current: Element | null = node; current; current = current.parentElement)
				if (current.scrollWidth > current.clientWidth + 1) return false;
			return true;
		})
	).toBe(true);
});

test('a compact trail number is sent only after choosing to search it', async ({ page }) => {
	await page.route('**/api/search', (r) => r.fulfill({ json: names }));
	await page.goto('/');
	const field = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await field.fill('47.63 N, 12.95 E');
	await expect(page.getByText(/Enter latitude and longitude/)).toBeVisible();
	await field.fill('E4');
	await expect(
		page.getByRole('listbox').getByRole('option', { name: /Search as a trail number/ })
	).toBeVisible();
	const sent = page.waitForRequest('**/api/search');
	await page.keyboard.press('Enter');
	expect((await sent).postDataJSON()).toMatchObject({ q: 'E4' });
	await expect(page.getByRole('listbox').getByRole('option', { name: /Mühlenweg/ })).toBeVisible();
});

test('a trail outside the current filters keeps the comparison and the panned list camera', async ({
	page,
	isMobile
}) => {
	test.skip(isMobile, 'The extra column needs a wide window.');
	await page.setViewportSize({ width: 1680, height: 960 });
	await page.route('**/api/search', (r) => r.fulfill({ json: names }));
	await page.goto('/trails#search=49.22,8.21,49.38,8.41,49.3,8.31&max=10&sort=name');
	const rows = page.getByRole('listitem');
	await expect(rows).toHaveCount(7);
	const original = await rows.allTextContents();
	await mapSurface(page).press('ArrowRight');
	const before = await hikeLine(page).first().getAttribute('d');
	await page.getByRole('combobox', { name: 'Search My Hikes, trails and places' }).fill('Mühle');
	await page.getByRole('option', { name: /Mühlenweg/ }).click();
	await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
	const list = page.getByRole('complementary', { name: 'Trail results' });
	await expect(list.getByRole('listitem')).toHaveText(original);
	await expect(list.locator('[aria-current]')).toHaveCount(0);
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(rows).toHaveText(original);
	await expect(hikeLine(page).first()).toHaveAttribute('d', before ?? '');
});
