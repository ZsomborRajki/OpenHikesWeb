import { expect, openHike, test } from './support/app.ts';
import { mapSurface, hikeLine } from './support/map.ts';
import { dayHikeRequests } from './support/tiles.ts';

test('Trails opens without asking for location, photos, forecasts or names', async ({ page }) => {
	const requests: string[] = [];
	page.on('request', (request) => {
		if (request.url().includes('/api/')) requests.push(request.url());
	});
	await page.addInitScript(() =>
		Object.defineProperty(navigator, 'geolocation', {
			get() {
				document.documentElement.dataset.asked = 'yes';
				return undefined;
			}
		})
	);
	await page.goto('/');
	await expect(page.getByRole('listitem').first()).toBeVisible();
	await expect(page).toHaveURL('/');
	await expect(page.locator('html')).not.toHaveAttribute('data-asked', 'yes');
	expect(requests).toEqual([]);
	await page.keyboard.press('/');
	await expect(page.getByRole('combobox')).toBeFocused();
	for (const name of ['Make a Trail', 'Import GPX', 'Get OpenHikes']) {
		await page.keyboard.press('Tab');
		await expect(page.getByRole('link', { name })).toBeFocused();
	}
});

for (const path of ['/', '/trails']) {
	test('both planners return to the same rows, focus and camera from ' + path, async ({ page }) => {
		await page.goto(path + '#search=49.22,8.21,49.38,8.41,49.3,8.31&sort=name');
		const rows = page.getByRole('listitem');
		await expect(rows.first()).toBeVisible();
		const original = await rows.allTextContents();
		const asks = dayHikeRequests(page);
		const line = hikeLine(page).first();
		const before = await line.getAttribute('d');
		await mapSurface(page).press('ArrowRight');
		await expect(line).not.toHaveAttribute('d', before ?? '');
		if (path === '/') await expect(page).toHaveURL(/&map=/);
		const address = page.url();
		const panned = await line.getAttribute('d');
		for (const name of ['Make a Trail', 'Import GPX', 'Make a Trail']) {
			const action = page.getByRole('link', { name });
			await action.press('Enter');
			const back = page.getByRole('button', { name: 'Trails', exact: true });
			await expect(back).toBeVisible();
			if (name === 'Make a Trail') {
				await mapSurface(page).press('ArrowLeft');
				await mapSurface(page).press('Enter');
				await expect(page).toHaveURL(/make#/);
				await back.press('Enter');
			} else await page.goBack();
			await expect(page).toHaveURL(address);
			await expect(action).toBeFocused();
			await expect(rows).toHaveText(original);
			await expect(line).toHaveAttribute('d', panned ?? '');
		}
		expect(asks()).toBe(0);
	});
}
test('panning and zooming keep the search, replace one entry and survive a reload', async ({
	page
}) => {
	await page.goto('/');
	const rows = page.getByRole('listitem');
	await expect(rows.first()).toBeVisible();
	const original = await rows.allTextContents();
	const entries = await page.evaluate(() => history.length);
	await mapSurface(page).press('ArrowLeft');
	await expect(page).toHaveURL(/#search=.*&map=/);
	const first = page.url();
	await page.getByRole('button', { name: 'Zoom in' }).press('Enter');
	await expect(page).not.toHaveURL(first);
	const address = page.url();
	expect(address.split('&map=')[0]).toBe(first.split('&map=')[0]);
	expect(await page.evaluate(() => history.length)).toBe(entries);
	const scale = page.getByRole('img', { name: /^Map scale,/ });
	const text = await scale.innerText();
	await page.reload();
	await expect(rows).toHaveText(original);
	await expect(scale).toHaveText(text);
	await expect(page).toHaveURL(address);
	await rows.first().getByRole('button').press('Enter');
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(rows.first().getByRole('button')).toBeFocused();
	await expect(page).toHaveURL(address);
});
test('an invalid camera has a keyboard path back to the list', async ({ page }) => {
	await page.goto('/#map=91.000,11.000,12.00');
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(page.getByRole('combobox')).toBeFocused();
	await expect(page.getByRole('listitem').first()).toBeVisible();
});
test('a shared hike opens alone with a way to Trails', async ({ page }) => {
	await openHike(page);
	await expect(page.getByRole('combobox')).toHaveCount(0);
	await page.getByRole('link', { name: 'Trails', exact: true }).press('Enter');
	await expect(page.getByRole('combobox')).toBeVisible();
});

test('My Location puts only a rounded map center in the address, even on a small phone', async ({
	page,
	context
}) => {
	await context.grantPermissions(['geolocation']);
	await context.setGeolocation({ latitude: 47.635271, longitude: 12.912648, accuracy: 75 });
	await page.setViewportSize({ width: 320, height: 480 });
	await page.goto('/');
	await expect(page.getByRole('listitem').first()).toBeVisible();
	for (const name of ['Make a Trail', 'Import GPX']) {
		const link = page.getByRole('link', { name });
		await link.focus();
		await expect(link).toBeInViewport({ ratio: 0.95 });
	}
	await page.getByRole('button', { name: 'My Location', exact: true }).press('Enter');
	await expect(page).toHaveURL(/&map=47\.635,12\.913,\d+\.\d{2}$/);
	expect(page.url()).not.toContain('47.635271');
	expect(page.url()).not.toContain('12.912648');
	await page.reload();
	await expect(page.getByRole('listitem').first()).toBeVisible();
	await expect(page.getByRole('img', { name: /My Location/ })).toHaveCount(0);
});

test('a broad map in the address waits for a useful scale', async ({ page }) => {
	const asks = dayHikeRequests(page);
	await page.goto('/#map=49.300,8.310,3.00');
	await expect(page.getByText(/Zoom in to search/)).toBeVisible();
	expect(asks()).toBe(0);
	await page.evaluate(() => {
		location.hash = 'map=49.300,8.310,11.50';
	});
	await expect(page.getByRole('listitem').first()).toBeVisible();
});

test('a pasted map without a search opens a fresh list in the same tab', async ({ page }) => {
	await page.goto('/#search=49.22,8.21,49.38,8.41,49.3,8.31&min=99999');
	await expect(page.getByText(/No trails match/)).toBeVisible();
	await page.evaluate(() => {
		location.hash = 'map=49.300,8.310,11.50';
	});
	await expect(page.getByRole('listitem').first()).toBeVisible();
	await page.goBack();
	await expect(page.getByText(/No trails match/)).toBeVisible();
});
test('two columns let a keyboard reader compare and return from the second trail', async ({
	page
}) => {
	await page.setViewportSize({ width: 1680, height: 960 });
	await page.goto('/');
	const rows = page.getByRole('listitem');
	await rows.first().getByRole('button').press('Enter');
	const comparison = page.getByRole('complementary', { name: 'Trail results' });
	await comparison.getByRole('listitem').nth(1).getByRole('button').press('Enter');
	await expect(comparison.getByRole('listitem').nth(1).getByRole('button')).toHaveAttribute(
		'aria-current',
		'page'
	);
	await page.goBack();
	await expect(rows.nth(1).getByRole('button')).toBeFocused();
});
