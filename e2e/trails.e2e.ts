import { readFile } from 'node:fs/promises';
import { test, expect } from './support/app.ts';
import { alternatives, hikeLine, mapSurface, pressFirstTrail } from './support/map.ts';
import { elevationResponse, answerDayHikes, dayHikeRequests, DAY_HIKES } from './support/tiles.ts';

test('a keyboard search uses the new map only on request, and opens and returns to a row', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'Browse Trails' }).press('Enter');
	const rows = page.getByRole('listitem');
	await expect(rows.first()).toBeVisible();
	const count = await rows.count();
	expect(count).toBeGreaterThan(1);
	expect(count).toBeLessThanOrEqual(25);
	await expect(hikeLine(page)).toHaveCount(count);
	const row = page.getByRole('button', { name: /Mühlenweg/ }).first();
	await expect(row).toContainText('black');
	await row.focus();
	await expect(alternatives(page)).toHaveCount(count - 1);
	const scale = page.getByRole('img', { name: /^Map scale,/ });
	const before = await scale.innerText();
	await row.press('Enter');
	await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Trails', exact: true })).toBeFocused();
	await expect(hikeLine(page)).toHaveCount(1);
	await expect(scale).not.toHaveText(before);
	await expect(page.getByRole('link', { name: 'View on OpenStreetMap' })).toHaveAttribute(
		'href',
		'https://www.openstreetmap.org/relation/29768'
	);
	await page.goBack();
	await expect(row).toBeFocused();
	await expect(scale).toHaveText(before);
	const search = page.getByRole('button', { name: 'Search This Area' });
	await expect(search).toHaveCount(0);
	await answerDayHikes(page, 'empty');
	const requests = dayHikeRequests(page);
	await mapSurface(page).press('ArrowRight');
	await expect(search).toBeVisible();
	expect(requests()).toBe(0);
	await search.press('Enter');
	await expect(page.getByText(/No waymarked trails/)).toBeVisible();
	await expect(hikeLine(page)).toHaveCount(0);
	expect(requests()).toBeGreaterThan(0);
});

test('a pointer highlights its row and opens a line by mouse or touch', async ({
	page,
	isMobile
}) => {
	await page.goto('/trails');
	const rows = page.getByRole('listitem');
	await rows.first().hover();
	await expect(hikeLine(page)).toHaveCount(1);
	await expect(alternatives(page)).not.toHaveCount(0);
	await pressFirstTrail(page, isMobile);
	await expect(page.getByRole('link', { name: 'View on OpenStreetMap' })).toBeVisible();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(rows.first()).toBeVisible();
	const size = page.viewportSize();
	if (!size) throw new Error('Missing window');
	const x = size.width * 0.68;
	const search = page.getByRole('button', { name: 'Search This Area' });
	await mapSurface(page).press('ArrowRight');
	await expect(search).toBeEnabled();
	await page.mouse.move(x, 135);
	await page.mouse.down();
	await page.mouse.move(x - 100, 135, { steps: 5 });
	await expect(search).toBeDisabled();
	await page.mouse.up();
	await expect(search).toBeEnabled();
	await expect(page.getByRole('button', { name: 'Search This Area' })).toBeVisible();
});

test('an incomplete list can ask again', async ({ page }) => {
	await answerDayHikes(page, 'partial');
	await page.goto('/trails');
	await expect(page.getByText(/Some trails may/)).toBeVisible();
	await expect(page.getByRole('listitem').first()).toBeVisible();
	await page.unroute(DAY_HIKES);
	await page.getByRole('button', { name: 'Try Again' }).click();
	await expect(page.getByText(/Some trails may/)).toHaveCount(0);
	await expect(page.getByRole('listitem').first()).toBeVisible();
});

test('only an opened trail reads heights and paths, downloads and opens in Edit Route', async ({
	page
}) => {
	const measurements: string[] = [];
	page.on('request', (request) => {
		if (/\/(routing|elevation)-/.test(request.url())) measurements.push(request.url());
	});
	await page.goto('/trails');
	const row = page.getByRole('button', { name: /Mühlenweg/ }).first();
	await expect(row).toBeVisible();
	expect(measurements).toEqual([]);
	await row.press('Enter');
	await expect(page).toHaveURL(/\/trails#29768@/);
	const chart = page.getByRole('slider', { name: 'Position along the trail' });
	await expect(chart).toBeVisible();
	expect(measurements.some((url) => url.includes('/routing-'))).toBe(true);
	await page.reload();
	await expect(chart).toBeVisible();
	await chart.press('ArrowRight');
	await page.getByRole('radio', { name: 'Difficulty' }).click();
	await expect(page.getByRole('radio', { name: 'Difficulty' })).toBeChecked();
	await page.getByRole('radio', { name: 'Elevation' }).click();
	await expect(page.getByRole('img', { name: 'Steepness colors' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'On the Trail' })).toBeVisible();
	await expect(page.getByText('Gemeinde Haßloch')).toBeVisible();
	for (const name of [
		'Distance',
		'Walking Time',
		'Highest Point',
		'Lowest Point',
		'Ascent',
		'Descent'
	])
		await expect(page.getByText(name, { exact: true })).toBeVisible();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: 'Download GPX' }).click();
	expect((await download).suggestedFilename().normalize('NFC')).toBe('Mühlenweg.gpx');
	await page.getByRole('button', { name: 'Edit Route' }).press('Enter');
	const end = page.getByRole('slider', { name: 'End of route' });
	const original = await end.getAttribute('aria-valuetext');
	const address = page.url();
	await end.press('PageDown');
	const reset = page.getByRole('button', { name: 'Start Over' });
	await expect(reset).toBeEnabled();
	const cut = await end.getAttribute('aria-valuetext');
	expect(cut).not.toBe(original);
	await reset.click();
	await expect(end).toHaveAttribute('aria-valuetext', original ?? '');
	await page.getByRole('button', { name: 'Undo' }).press('Enter');
	await expect(end).toHaveAttribute('aria-valuetext', cut ?? '');
	await page.keyboard.press('Control+Shift+z');
	await expect(reset).toBeDisabled();
	await expect(page).toHaveURL(address);
	await page.getByRole('button', { name: 'Mühlenweg', exact: true }).click();
	await expect(chart).toBeVisible();
	await expect(page.getByRole('button', { name: 'Edit Route' })).toBeFocused();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(page.getByRole('link', { name: 'Shared Hikes' })).toBeFocused();
	await expect(row).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search This Area' })).toHaveCount(0);
});

test('a trail link can retry, distinguish a missing relation and return to the map', async ({
	page
}) => {
	await answerDayHikes(page, 'fail');
	await page.goto('/trails#29768@49.35,8.27');
	await expect(page.getByRole('heading', { name: 'Trail Unavailable' })).toBeVisible();
	await page.unroute(DAY_HIKES);
	await page.getByRole('button', { name: 'Try Again' }).click();
	await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
	await page.goto('/trails#9999999@49.35,8.27');
	await expect(page.getByRole('heading', { name: 'Trail Not Found' })).toBeVisible();
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(page.getByRole('listitem').first()).toBeVisible();
});

for (const fail of [false, true]) {
	test(
		'download and editor wait for elevations to ' + (fail ? 'fail' : 'arrive'),
		async ({ page }) => {
			const release = await elevationResponse(page, fail);
			await page.goto('/trails#29768@49.35,8.27');
			const edit = page.getByRole('button', { name: 'Edit Route' });
			const save = page.getByRole('button', { name: 'Download GPX' });
			await expect(edit).toBeDisabled();
			await expect(save).toBeDisabled();
			await save.press('Enter');
			await edit.press('Enter');
			await expect(edit).toBeFocused();
			release();
			await expect(edit).toBeEnabled();
			await expect(save).toBeEnabled();
			if (fail) await expect(page.getByText(/Elevations are unavailable/)).toBeVisible();
			const original = page.waitForEvent('download');
			await save.press('Enter');
			expect((await readFile(await (await original).path(), 'utf8')).includes('<ele>')).toBe(!fail);
			await edit.press('Enter');
			await page.getByRole('slider', { name: 'End of route' }).press('PageDown');
			await save.click();
			const trimmed = page.waitForEvent('download');
			await page.getByRole('dialog').getByRole('button', { name: 'Download' }).click();
			expect((await readFile(await (await trimmed).path(), 'utf8')).includes('<ele>')).toBe(!fail);
		}
	);
}

test('a map that loads after the detail returns to nearby trails', async ({ page }) => {
	const release = Promise.withResolvers<undefined>();
	const held = Promise.withResolvers<undefined>();
	await page.route('**/_app/immutable/chunks/*.js', async (route) => {
		const response = await route.fetch();
		if ((await response.text()).includes('Sketch: the hike to scale')) {
			held.resolve(undefined);
			await release.promise;
		}
		return route.fulfill({ response });
	});
	await page.goto('/trails#29768@49.35,8.27', { waitUntil: 'commit' });
	await held.promise;
	await expect(page.getByRole('heading', { name: 'Mühlenweg' })).toBeVisible();
	release.resolve(undefined);
	await expect(hikeLine(page)).toHaveCount(1);
	// Later navigation can preload more chunks after the test has ended.
	await page.unrouteAll({ behavior: 'wait' });
	await page.getByRole('button', { name: 'Trails', exact: true }).click();
	await expect(page.getByRole('link', { name: 'Shared Hikes' })).toBeFocused();
	await expect(page.getByRole('button', { name: /Mühlenweg/ }).first()).toBeVisible();
	await expect(page.getByRole('button', { name: 'Search This Area' })).toHaveCount(0);
});
