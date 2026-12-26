import { expect, test } from './support/app.ts';
import { pin, stop } from './support/map.ts';
import { readDraftFragment } from '../src/lib/maker/draft-link.ts';

const town = { name: 'Haßloch', kind: 'town', id: 'n42', latitude: 49.3, longitude: 8.31 };
const trail = { ...town, name: 'Mühlenweg', kind: 'trail', id: 'r29768', relationId: 29768 };
const names = { places: [town], trails: [trail] };

test('a keyboard search opens a town, then a nearby trail, and Back returns to the list', async ({
	page
}) => {
	await page.route('**/api/search', (r) => r.fulfill({ json: names }));
	await page.goto('/');
	const field = page.getByRole('combobox', { name: 'Search trails and places' });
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
	await expect(page.getByRole('option', { selected: true })).toContainText('Mühlenweg');
	await field.press('ArrowDown');
	const active = page.getByRole('option', { selected: true });
	await expect(active).toContainText('Haßloch');
	await expect(field).toHaveAttribute(
		'aria-activedescendant',
		(await active.getAttribute('id')) ?? ''
	);
	await page.keyboard.press('Enter');
	await expect(pin(page, 'Haßloch')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search This Area' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/trails#search=/);
	const first = page.getByRole('listitem').first().getByRole('button');
	await expect(first).toBeVisible();
	for (let i = 0; i < 20 && !(await first.evaluate((node) => node.matches(':focus'))); i++)
		await page.keyboard.press('Tab');
	await expect(first).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/trails#\d+@/);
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
	const field = page.getByRole('combobox', { name: 'Search trails and places' });
	await field.fill('91, 13');
	await expect(page.getByText('Those coordinates are outside the map.')).toBeVisible();
	await field.fill('47.63, 12.95');
	await page.getByRole('option', { name: /Show on map/ }).click();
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
	const field = page.getByRole('combobox', { name: 'Search trails and places' });
	const root = page.locator('html');
	await field.fill('Old');
	await expect(root).toHaveAttribute('data-success', 'asked');
	await field.fill('Old Failure');
	await expect(root).toHaveAttribute('data-success', 'cancelled');
	await expect(root).toHaveAttribute('data-failure', 'asked');
	await field.fill('New');
	await expect(root).toHaveAttribute('data-failure', 'cancelled');
	await expect(page.getByRole('option')).toHaveCount(2);
	await page.evaluate(() => window.dispatchEvent(new Event('release')));
	await expect(root).toHaveAttribute('data-failure', 'finished');
	await expect(root).toHaveAttribute('data-success', 'finished');
	await expect(page.getByRole('option')).toHaveCount(2);
	await field.press('Escape');
	await expect(field).toHaveAttribute('aria-expanded', 'false');
	await field.fill('Mühle');
	await page.getByRole('option', { name: /Mühlenweg/ }).click();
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
	const field = page.getByRole('combobox');
	await field.fill('Busy');
	await expect(page.getByText(/Too many searches/)).toBeVisible();
	await field.fill('Offline');
	await expect(page.getByText(/couldn’t connect/)).toBeVisible();
	await field.fill('Nothing');
	await expect(page.getByText(/No matches/)).toBeVisible();
});
