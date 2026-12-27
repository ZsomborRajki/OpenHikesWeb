import { walk } from '#lib/library/library.fixtures.ts';
import { test, expect } from './support/app.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { hikeLine, mapSurface, pin, pointAlong, pressLine } from './support/map.ts';
import { overlappingRoutes } from './support/tiles.ts';
import { violations } from './support/accessibility.ts';

test('a filtered list returns to its row, selection, sort and camera without sharing the query', async ({
	page
}) => {
	const requests: string[] = [];
	page.on('request', (req) => {
		if (req.url().includes('/api/')) requests.push(req.url());
	});
	await savedHikes(page, [
		{ ...walk(), title: 'Ridge', notes: 'privateword 名古屋から御在所岳を目指す' },
		{ ...walk('two'), title: 'Lake' }
	]);
	const field = page.getByRole('searchbox', { name: 'Filter My Hikes' });
	await field.fill('御在所岳');
	await expect(page.getByRole('link', { name: /Ridge/ })).toBeVisible();
	await expect(page.getByRole('link', { name: /Lake/ })).toHaveCount(0);
	await field.fill('privateword');
	const order = page.getByRole('combobox', { name: 'Sort by' });
	await order.selectOption('name');
	await page.getByRole('checkbox').check();
	const row = page.getByRole('link', { name: /Ridge/ });
	await mapSurface(page).press('ArrowRight');
	const line = hikeLine(page).first();
	const path = await line.getAttribute('d');
	await row.press('Enter');
	await page.getByRole('button', { name: 'My Hikes', exact: true }).press('Enter');
	await expect(row).toBeFocused();
	await expect(line).toHaveAttribute('d', path ?? '');
	for (const name of ['Make a Trail', 'Import GPX', 'Trails']) {
		const launch = page.getByRole('link', { name, exact: true });
		await launch.press('Enter');
		if (name === 'Trails')
			await page.getByRole('link', { name: 'My Hikes', exact: true }).press('Enter');
		else await page.getByRole('button', { name: 'My Hikes', exact: true }).press('Enter');
		await expect(launch).toBeFocused();
		await expect(field).toHaveValue('privateword');
		await expect(order).toHaveValue('name');
		await expect(page.getByRole('checkbox')).toBeChecked();
		await expect(page).toHaveURL('/hikes');
	}
	expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('privateword');
	expect(requests).toEqual([]);
	await page.reload();
	await expect(field).toHaveValue('');
	await expect(order).toHaveValue('newest');
});

test('returning from a personal search result restores the field without repeating the search', async ({
	page
}) => {
	await page.clock.install();
	const calls: string[] = [];
	page.on('request', (req) => {
		if (req.url().endsWith('/api/search')) calls.push(req.url());
	});
	await savedHikes(page, [walk()]);
	await page.getByRole('link', { name: 'Trails', exact: true }).press('Enter');
	const field = page.getByRole('combobox', { name: /Search My Hikes/ });
	const disclosure =
		'Search text goes to openhikes.app for trails and places. Search privately in My Hikes.';
	await expect(field).toHaveAccessibleDescription(disclosure);
	await expect(page.getByText(disclosure)).toBeVisible();
	await field.fill('Thum');
	await page.getByRole('option', { name: /Thumsee/ }).click();
	const count = calls.length;
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('Thum');
	await expect(field).toHaveAttribute('aria-expanded', 'false');
	await page.goForward();
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('Thum');
	await expect(field).toHaveAttribute('aria-expanded', 'false');
	expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('Thum');
	// Cross the search debounce without issuing another request.
	await page.clock.fastForward(1000);
	expect(calls).toHaveLength(count);
	const row = page.getByRole('listitem').first().getByRole('button');
	await row.press('Enter');
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(row).toBeFocused();
	await expect(field).toHaveValue('');
});

test('a shared search keeps focus and filters on a second visit to a local result', async ({
	page
}) => {
	await savedHikes(page, [walk()]);
	await expect(page.getByRole('link', { name: /Thumsee/ })).toBeVisible();
	const link = '/#search=49.3,8.25,49.4,8.29,49.35,8.27';
	await page.goto(link);
	const row = page.getByRole('listitem').first();
	await expect(row).toBeVisible();
	const field = page.getByRole('combobox', { name: /Search My Hikes/ });
	await field.fill('Thum');
	await page.getByRole('option', { name: /Thumsee/ }).click();
	for (const visit of [1, 2]) {
		if (visit === 2) await page.goForward();
		await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
		await expect(page).toHaveURL(link);
		await expect(field).toBeFocused();
		await expect(field).toHaveValue('Thum');
		await expect(row).toBeVisible();
	}
});

test('switching lists preserves a place and makes both planners visible on a small phone', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 480 });
	await page.goto('/');
	const field = page.getByRole('combobox', { name: /Search My Hikes/ });
	await field.fill('47.63, 12.95');
	await field.press('Enter');
	await expect(pin(page, '47.63, 12.95')).toBeVisible();
	const link = page.getByRole('link', { name: 'My Hikes', exact: true });
	await link.press('Enter');
	await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toBeVisible();
	for (const name of ['Make a Trail', 'Import GPX'])
		await expect(page.getByRole('link', { name })).toBeInViewport({ ratio: 0.99 });
	expect(await violations(page)).toEqual([]);
	await page.goBack();
	await expect(link).toBeFocused();
	await expect(pin(page, '47.63, 12.95')).toBeVisible();
});

test('deleting from a directly opened list leaves just one list entry behind', async ({ page }) => {
	await savedHikes(page, [walk()]);
	const row = page.getByRole('link', { name: /Thumsee/ });
	// Finish the initial migration before leaving the app for a static document.
	await expect(row).toBeVisible();
	await page.goto('/support/');
	await expect(page.getByRole('heading', { name: 'Support', level: 1 })).toBeVisible();
	await page.goto('/hikes');
	await row.press('Enter');
	await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
	await page.getByRole('button', { name: 'Delete', exact: true }).click();
	const undo = page.getByRole('button', { name: 'Undo Delete' });
	await expect(undo).toBeFocused();
	await expect(row).toHaveCount(0);
	await undo.press('Enter');
	await expect(page.getByText('Hikes restored.', { exact: true })).toBeVisible();
	await expect(row).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL('/support/');
});

test('a saved map line returns keyboard focus to the map', async ({ page }) => {
	await savedHikes(page, [walk()]);
	await expect(page.getByRole('listitem')).toHaveCount(1);
	await pressLine(page, 0.5);
	const back = page.getByRole('button', { name: 'My Hikes', exact: true });
	await back.press('Enter');
	await expect(mapSurface(page)).toBeFocused();
	await page.goForward();
	await back.press('Enter');
	await expect(mapSurface(page)).toBeFocused();
});

test('opening a line on the map keeps the offset in a long personal list', async ({ page }) => {
	await savedHikes(page, [walk()], 72);
	const rows = page.getByRole('listitem');
	await expect(rows).toHaveCount(72);
	await rows.nth(62).evaluate((row) => row.scrollIntoView({ block: 'center' }));
	const offset = () => page.locator('#screen-panel').evaluate((panel) => panel.scrollTop);
	const top = await offset();
	expect(top).toBeGreaterThan(0);
	const at = await pointAlong(hikeLine(page).first(), 0.5);
	await page.mouse.click(at.x, at.y);
	const back = page.getByRole('button', { name: 'My Hikes', exact: true });
	await back.press('Enter');
	await expect(mapSurface(page)).toBeFocused();
	await expect.poll(offset).toBe(top);
});

test('Back distinguishes previews on multiple visits to the same trail list URL', async ({
	page
}) => {
	await page.goto('/');
	const field = page.getByRole('combobox', { name: /Search My Hikes/ });
	const personal = page.getByRole('link', { name: 'My Hikes', exact: true });
	const trails = page.getByRole('link', { name: 'Trails', exact: true });
	for (const coordinate of ['47.63, 12.95', '47.55, 12.89']) {
		if (coordinate === '47.55, 12.89') {
			await trails.press('Enter');
			await expect(pin(page, '47.63, 12.95')).toBeVisible();
		}
		await field.fill(coordinate);
		await field.press('Enter');
		await expect(pin(page, coordinate)).toBeVisible();
		await expect(page).toHaveURL('/');
		expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain('47.');
		await personal.press('Enter');
		await expect(trails).toBeVisible();
	}
	await page.goBack();
	await expect(pin(page, '47.55, 12.89')).toBeVisible();
	await page.goBack();
	await expect(trails).toBeVisible();
	await page.goBack();
	await expect(pin(page, '47.63, 12.95')).toBeVisible();
	await expect(personal).toBeFocused();
});

test('a waymarked route picked on the My Hikes map returns to that map', async ({ page }) => {
	await overlappingRoutes(page);
	await page.goto('/#search=49.3,8.25,49.4,8.29,49.35,8.27&min=99999');
	await expect(page.getByText(/No trails match/)).toBeVisible();
	await page.getByRole('link', { name: 'My Hikes', exact: true }).press('Enter');
	await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toBeVisible();
	const map = mapSurface(page);
	await map.press('Enter');
	await page
		.getByRole('dialog')
		.getByRole('button', { name: /Mühlenweg/ })
		.press('Enter');
	await expect(page.getByRole('heading', { name: 'Mühlenweg', level: 1 })).toBeVisible();
	await page.getByRole('button', { name: 'My Hikes', exact: true }).press('Enter');
	await expect(page).toHaveURL('/hikes');
	await expect(map).toBeFocused();
});

for (const personal of [true, false]) {
	const name = personal ? 'My Hikes' : 'Trails';
	test('Forward remembers the ordinary maker launcher from ' + name, async ({ page }) => {
		await page.goto(personal ? '/hikes' : '/');
		if (!personal) {
			const field = page.getByRole('combobox');
			await field.fill('47.63, 12.95');
			await field.press('Enter');
			await expect(pin(page, '47.63, 12.95')).toBeVisible();
		}
		const make = page.getByRole('link', { name: 'Make a Trail' });
		await make.press('Enter');
		await expect(page.getByRole('heading', { name: 'New Trail' })).toBeVisible();
		await mapSurface(page).press('Enter');
		await expect(page).toHaveURL(/make#/);
		await page.goBack();
		await expect(make).toBeFocused();
		await page.goForward();
		await page.getByRole('button', { name, exact: true }).press('Enter');
		await expect(make).toBeFocused();
		await expect(make).toBeInViewport();
	});
	test('returning to a clicked row restores the scroll offset of ' + name, async ({ page }) => {
		if (personal) await savedHikes(page, [walk()], 60);
		else await page.goto('/');
		const rows = page.getByRole('listitem');
		if (personal) await expect(rows).toHaveCount(60);
		const row = (personal ? rows.nth(29) : rows.last()).getByRole(personal ? 'link' : 'button');
		await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
		const offset = () => page.locator('#screen-panel').evaluate((panel) => panel.scrollTop);
		const top = await offset();
		expect(top).toBeGreaterThan(0);
		await row.click();
		await page.getByRole('button', { name, exact: true }).click();
		await expect(row).toBeFocused();
		await expect(row).toBeInViewport();
		await expect.poll(offset).toBe(top);
	});
}
test('switching lists remembers the moved place and its underlying search separately', async ({
	page
}) => {
	await page.goto('/');
	const line = hikeLine(page).first();
	await expect(line).toBeVisible();
	await mapSurface(page).press('ArrowRight');
	await expect(page).toHaveURL(/&map=/);
	const path = await line.getAttribute('d');
	const field = page.getByRole('combobox');
	await field.fill('47.63, 12.95');
	await field.press('Enter');
	const marker = pin(page, '47.63, 12.95');
	const left = () => marker.evaluate((el) => el.getBoundingClientRect().left);
	const initial = await left();
	const y = await marker.evaluate((el) => el.getBoundingClientRect().top);
	await page.mouse.move(initial - 50, y);
	await page.mouse.down();
	await page.mouse.move(initial + 50, y, { steps: 5 });
	await page.mouse.up();
	await expect.poll(left).not.toBe(initial);
	const moved = await left();
	await page.getByRole('link', { name: 'My Hikes', exact: true }).click();
	await expect(page).toHaveURL('/hikes');
	await page.goBack();
	await expect.poll(left).toBe(moved);
	await page.getByRole('button', { name: 'Close', exact: true }).click();
	await expect(line).toHaveAttribute('d', path ?? '');
});

test('two visits to one inherited place keep separate pans', async ({ page }) => {
	await page.goto('/');
	const field = page.getByRole('combobox');
	const name = '47.63, 12.95';
	await field.fill(name);
	await field.press('Enter');
	const marker = pin(page, name);
	const left = () => marker.evaluate((el) => el.getBoundingClientRect().left);
	const visit = async () => {
		const x = await left();
		const y = await marker.evaluate((el) => el.getBoundingClientRect().top);
		await page.mouse.move(x - 50, y);
		await page.mouse.down();
		await page.mouse.move(x + 50, y, { steps: 5 });
		await page.mouse.up();
		await expect.poll(left).not.toBe(x);
		const result = await left();
		await page.getByRole('link', { name: 'My Hikes', exact: true }).press('Enter');
		await expect(page).toHaveURL('/hikes');
		return result;
	};
	const first = await visit();
	await page.getByRole('link', { name: 'Trails', exact: true }).press('Enter');
	await expect.poll(left).toBe(first);
	const second = await visit();
	await page.goBack();
	await expect.poll(left).toBe(second);
	await page.goBack();
	await expect(page).toHaveURL('/hikes');
	await page.goBack();
	await expect.poll(left).toBe(first);
});

test('each My Hikes entry keeps its panel offset through repeated list switches', async ({
	page
}) => {
	await savedHikes(page, [walk()], 60);
	const panel = page.locator('#screen-panel');
	const offset = () => panel.evaluate((el) => el.scrollTop);
	const trails = page.getByRole('link', { name: 'Trails', exact: true });
	const personal = page.getByRole('link', { name: 'My Hikes', exact: true });
	for (const top of [16, 32]) {
		if (top === 32) await personal.press('Enter');
		await expect(page.getByRole('listitem')).toHaveCount(60);
		await panel.evaluate((el, y) => el.scrollTo(0, y), top);
		await expect.poll(offset).toBe(top);
		await trails.evaluate((el) => (el as HTMLAnchorElement).click());
		await expect(personal).toBeVisible();
	}
	await page.goBack();
	await expect(trails).toBeFocused();
	await expect.poll(offset).toBe(32);
	await page.goBack();
	await expect(personal).toBeVisible();
	await page.goBack();
	await expect(trails).toBeFocused();
	await expect.poll(offset).toBe(16);
});

test('a later maker launch leaves the original place launcher intact', async ({ page }) => {
	await page.goto('/');
	const field = page.getByRole('combobox');
	await field.fill('47.63, 12.95');
	await field.press('Enter');
	const start = page.getByRole('link', { name: 'Start a Trail Here' });
	await start.press('Enter');
	await expect(page).toHaveURL(/make#/);
	const map = mapSurface(page);
	await map.press('ArrowRight');
	await map.press('Enter');
	const save = page.getByRole('button', { name: 'Save', exact: true });
	await expect(save).toBeEnabled({ timeout: 15000 });
	await save.press('Enter');
	await page.getByRole('link', { name: 'Open in My Hikes' }).press('Enter');
	await page.getByRole('link', { name: 'My Hikes', exact: true }).press('Enter');
	await page.getByRole('link', { name: 'Make a Trail' }).press('Enter');
	await expect(page).toHaveURL('/make');
	for (const path of [/\/hikes$/, /\/hikes\//, /\/make#/, /\/$/]) {
		await page.goBack();
		await expect(page).toHaveURL(path);
	}
	await expect(start).toBeFocused();
	await page.goForward();
	await page.getByRole('button', { name: 'Trails', exact: true }).press('Enter');
	await expect(start).toBeFocused();
});
