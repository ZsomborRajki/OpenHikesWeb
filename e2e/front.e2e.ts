import { expect, openHike, test } from './support/app.ts';
import { mapSurface, hikeLine, pin } from './support/map.ts';
import { dayHikeRequests } from './support/tiles.ts';

test('Trails opens without asking for location, photos, forecasts or names', async ({
	page,
	browserName
}) => {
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
		await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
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
			if (name === 'Make a Trail') {
				await page.goForward();
				await back.press('Enter');
				await expect(action).toBeFocused();
			}
			await expect(rows).toHaveText(original);
			await expect(line).toHaveAttribute('d', panned ?? '');
		}
		expect(asks()).toBe(0);
	});
}
test('filtering after a trip to the planner refreshes rows and map from the same search', async ({
	page
}) => {
	await page.goto('/');
	const rows = page.getByRole('listitem');
	await expect(rows.first()).toBeVisible();
	const original = await rows.allTextContents();
	const asks = dayHikeRequests(page);
	await page.getByRole('link', { name: 'Import GPX' }).press('Enter');
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(rows).toHaveText(original);
	const toggle = page.getByText(/^Filter and Sort/);
	await toggle.press('Enter');
	const maximum = page.getByLabel('Maximum (km)');
	await maximum.fill('0');
	await maximum.press('Enter');
	await expect(page).toHaveURL(/&max=0/);
	await expect(rows).toHaveCount(0);
	await expect(hikeLine(page)).toHaveCount(0);
	await toggle.press('Enter');
	await page.getByRole('button', { name: 'Reset' }).press('Enter');
	await expect(rows).toHaveText(original);
	await expect(hikeLine(page)).not.toHaveCount(0);
	expect(asks()).toBe(0);
});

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

		await expect(link).toBeInViewport({ ratio: 0.95 });
	}
	await page.keyboard.press('/');
	const field = page.getByRole('combobox', { name: /Search My Hikes/ });
	await expect(field).toBeFocused();
	await expect(field).toBeInViewport({ ratio: 0.95 });
	await expect(page.getByText(/Search text goes to openhikes.app/)).toBeInViewport({ ratio: 0.95 });
	await page.getByRole('button', { name: 'My Location', exact: true }).press('Enter');
	await expect(page).toHaveURL(/&map=47\.635,12\.913,\d+\.\d{2}$/);
	expect(page.url()).not.toContain('47.635271');
	expect(page.url()).not.toContain('12.912648');
	await page.reload();
	await expect(page.getByRole('listitem').first()).toBeVisible();
	await expect(page.getByRole('img', { name: /My Location/ })).toHaveCount(0);
});

test('a keyboard search reveals its privacy notice over a compact place preview', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 480 });
	await page.goto('/');
	const field = page.getByRole('combobox', { name: /Search My Hikes/ });
	await field.fill('47.63, 12.95');
	await page.getByRole('option', { name: /47.63/ }).click();
	await expect(page.getByRole('link', { name: 'Start a Trail Here' })).toBeVisible();
	const sheet = page.getByRole('main');
	const resize = page.getByRole('button', { name: 'Resize panel' });
	const height = async () => (await sheet.boundingBox())?.height ?? 0;
	const initial = await height();
	await resize.press('Enter');
	await expect.poll(height).toBeGreaterThan(initial);
	await resize.press('Enter');
	await expect.poll(height).toBeLessThan(initial);
	await page.keyboard.press('/');
	await expect(field).toBeFocused();
	await expect.poll(height).toBe(initial);
	await expect(field).toBeInViewport({ ratio: 0.95 });
	await expect(page.getByText(/Search text goes to openhikes.app/)).toBeInViewport({ ratio: 0.95 });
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
	await page.goForward();
	const back = page.getByRole('button', { name: 'Trails', exact: true });
	await expect(back).toBeVisible();
	const address = page.url();
	await page.reload();
	await back.press('Enter');
	await expect(page).toHaveURL('/');
	await page.goForward();
	await expect(page).toHaveURL(address);
});

for (const action of ['Make a Trail', 'Import GPX']) {
	test(action + ' keeps its list through a planner reload', async ({ page }) => {
		await page.goto('/#search=49.22,8.21,49.38,8.41,49.3,8.31&sort=name');
		await expect(page.getByRole('listitem').first()).toBeVisible();
		await mapSurface(page).press('ArrowRight');
		await expect(page).toHaveURL(/&map=/);
		const list = page.url();
		await page.getByRole('link', { name: action }).press('Enter');
		if (action === 'Make a Trail') {
			await expect(page.getByRole('heading', { name: 'New Trail' })).toBeVisible();
			await mapSurface(page).press('Enter');
			await expect(page).toHaveURL(/make#/);
		}
		const back = page.getByRole('button', { name: 'Trails', exact: true });
		await expect(back).toBeVisible();
		await page.reload();
		await back.press('Enter');
		await expect(page).toHaveURL(list);
		await expect(page.getByText('by name', { exact: true })).toBeVisible();
	});
}
test('a planner opened directly links to Trails even with a preceding page', async ({ page }) => {
	await page.goto('/about/');
	await page.goto('/make');
	await page.getByRole('link', { name: 'Trails', exact: true }).press('Enter');
	await expect(page).toHaveURL('/');
});
test('a bare list remains behind an opened trail through reload and Forward', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('listitem').first().getByRole('button').press('Enter');
	const back = page.getByRole('button', { name: 'Trails', exact: true });
	await expect(back).toBeVisible();
	const address = page.url();
	await page.reload();
	await back.press('Enter');
	await expect(page).toHaveURL('/');
	await page.goForward();
	await expect(page).toHaveURL(address);
	await expect(back).toBeFocused();
});
test('starting at a place keeps its preview and launcher on return', async ({ page }) => {
	await page.goto('/');
	const input = page.getByRole('combobox', { name: 'Search My Hikes, trails and places' });
	await input.fill('47.63, 12.95');
	await input.press('Enter');
	const start = page.getByRole('link', { name: 'Start a Trail Here' });
	await start.press('Enter');
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(start).toBeFocused();
	await expect(page.getByRole('img', { name: '47.63, 12.95' })).toBeVisible();
	await page.getByRole('button', { name: 'Close', exact: true }).press('Enter');
	await expect(input).toBeFocused();
	await page.goForward();
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(page.getByRole('link', { name: 'Make a Trail' })).toBeFocused();
	await expect(start).toHaveCount(0);
});

test('returning from Import GPX keeps the panel where its link was pressed', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await expect(page.getByRole('listitem').first()).toBeVisible();
	const panel = page.locator('#screen-panel');
	const offset = () => panel.evaluate((element) => element.scrollTop);
	await panel.evaluate((element) => element.scrollTo({ top: 24 }));
	const top = await offset();
	expect(top).toBeGreaterThan(0);
	const link = page.getByRole('link', { name: 'Import GPX' });
	await expect(link).toBeInViewport({ ratio: 0.99 });
	await link.click();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(link).toBeFocused();
	await expect.poll(offset).toBe(top);
});

test('Forward keeps the ordinary maker launcher when a place is also previewed', async ({
	page
}) => {
	await page.goto('/');
	const field = page.getByRole('combobox');
	await field.fill('47.63, 12.95');
	await field.press('Enter');
	await expect(pin(page, '47.63, 12.95')).toBeVisible();
	const make = page.getByRole('link', { name: 'Make a Trail' });
	await make.press('Enter');
	await expect(page.getByRole('heading', { name: 'New Trail' })).toBeVisible();
	await mapSurface(page).press('Enter');
	await expect(page).toHaveURL(/make#/);
	await page.goBack();
	await expect(make).toBeFocused();
	await page.goForward();
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(make).toBeFocused();
	await expect(make).toBeInViewport();
});

test('returning to a lower trail restores the clicked row and list offset', async ({ page }) => {
	await page.goto('/');
	const row = page.getByRole('listitem').last().getByRole('button');
	await row.evaluate((el) => el.scrollIntoView({ block: 'end' }));
	// Keep the row fully visible without aligning it to an edge.
	const panel = page.locator('#screen-panel');
	await panel.evaluate((element) => element.scrollBy(0, 10));
	const offset = () => panel.evaluate((element) => element.scrollTop);
	const top = await offset();
	expect(top).toBeGreaterThan(0);
	await row.click();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(row).toBeFocused();
	await expect(row).toBeInViewport();
	await expect.poll(offset).toBe(top);
});

test('a panned preview survives planning and repeats at the original center', async ({ page }) => {
	await page.goto('/');
	const line = hikeLine(page).first();
	await expect(line).toBeVisible();
	await mapSurface(page).press('ArrowRight');
	await expect(page).toHaveURL(/&map=/);
	const path = await line.getAttribute('d');
	const field = page.getByRole('combobox');
	const name = '47.63, 12.95';
	const marker = pin(page, name);
	const left = () => marker.evaluate((el) => el.getBoundingClientRect().left);
	await field.fill(name);
	await field.press('Enter');
	const initial = await left();
	const y = await marker.evaluate((el) => el.getBoundingClientRect().top);
	await page.mouse.move(initial - 50, y);
	await page.mouse.down();
	await page.mouse.move(initial + 50, y, { steps: 5 });
	await page.mouse.up();
	await expect.poll(left).not.toBe(initial);
	const moved = await left();
	await page.getByRole('link', { name: 'Import GPX' }).click();
	await expect(page).toHaveURL('/edit');
	await page.goBack();
	await expect.poll(left).toBe(moved);
	await field.fill(name);
	await field.press('Enter');
	await expect.poll(left).toBe(initial);
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(line).toHaveAttribute('d', path ?? '');
});
