import type { Locator } from '@playwright/test';
import { expect, openHike, test } from './support/app.ts';
import { hikeLine, hikeWidth } from './support/map.ts';

/** Whether all of `target` is in the window's width and above the top of `sheet`. */
async function isAboveSheet(target: Locator, sheet: Locator, width: number): Promise<boolean> {
	const [box, sheetBox] = await Promise.all([target.boundingBox(), sheet.boundingBox()]);
	if (box === null || sheetBox === null) return false;
	return box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= sheetBox.y;
}

/** Whether all of `target` lies between the left and right edges of `container`. */
async function isAcross(target: Locator, container: Locator): Promise<boolean> {
	const [box, containerBox] = await Promise.all([target.boundingBox(), container.boundingBox()]);
	if (box === null || containerBox === null) return false;
	return box.x >= containerBox.x && box.x + box.width <= containerBox.x + containerBox.width;
}

test.describe('the layout', () => {
	test('puts the panel beside the map in a wide window', async ({ page }, testInfo) => {
		test.skip(testInfo.project.name !== 'desktop', 'A phone is not a wide window.');
		await page.goto('/');

		await expect(page.getByRole('main')).toHaveAttribute('data-layout', 'sidePanel');
		await expect(page.getByRole('button', { name: 'Resize panel' })).toHaveCount(0);
	});

	test('puts a sheet over the map on a phone, which steps through its detents', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'phone', 'A wide window has no sheet.');
		await page.goto('/');
		const sheet = page.getByRole('main');
		const grabber = page.getByRole('button', { name: 'Resize panel' });
		const height = async () => (await sheet.boundingBox())?.height ?? 0;
		await expect(sheet).toHaveAttribute('data-layout', 'bottomSheet');
		const medium = await height();

		await grabber.click();
		await expect.poll(height).toBeGreaterThan(medium);

		await grabber.click();
		await expect.poll(height).toBeLessThan(medium);

		await grabber.click();
		await expect.poll(height).toBe(medium);
	});

	test('keeps the hike on screen through a window resized from a panel to a sheet', async ({
		page
	}, testInfo) => {
		test.skip(testInfo.project.name !== 'desktop', 'A phone does not resize its window.');
		await openHike(page);

		await page.setViewportSize({ width: 500, height: 800 });

		const sheet = page.getByRole('main');
		await expect(sheet).toHaveAttribute('data-layout', 'bottomSheet');
		await expect(page.getByRole('heading', { name: 'Thumsee Loop', level: 1 })).toBeVisible();
		// The whole line on the map that is left above the sheet, as framing inside the insets puts it.
		await expect.poll(() => isAboveSheet(hikeLine(page), sheet, 500)).toBe(true);
	});

	test('keeps the hike’s controls inside the panel with the browser’s text at twice its size', async ({
		page
	}) => {
		await openHike(page);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		await page.addStyleTag({
			content: 'html { font-size: 200% !important; letter-spacing: 0.12em !important; }'
		});

		const panel = page.getByRole('main');
		const colorBy = page.getByRole('radiogroup', { name: 'Color By' });
		for (const target of [
			...(await colorBy.getByRole('radio').all()),
			page.getByRole('img', { name: 'Steepness colors' }),
			page.getByRole('button', { name: 'Places Around Trail', exact: true }),
			page.getByRole('link', { name: 'Get OpenHikes', exact: true }),
			page.getByRole('heading', { name: 'Trail', level: 2 })
		]) {
			await expect.poll(() => isAcross(target, panel)).toBe(true);
		}
	});
});

test.describe('working beside the map', () => {
	test.skip(({ isMobile }) => isMobile, 'These windows resize across breakpoints.');

	test('keeps the framed line still during a scrub and reveals the focused chart when it undocks', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1080, height: 640 });
		await openHike(page);
		await page.getByRole('separator', { name: 'Panel width' }).press('End');
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await expect(page.getByRole('region', { name: 'Trail', exact: true })).toBeVisible();
		const figure = page.getByRole('figure').filter({ has: chart });
		await expect.poll(() => isAboveSheet(hikeLine(page), figure, 1080)).toBe(true);
		const path = await hikeLine(page).boundingBox();
		const initial = await figure.boundingBox();
		await chart.hover();
		await expect(chart).toHaveAttribute('aria-valuetext', /grade/);
		expect(await figure.boundingBox()).toEqual(initial);
		expect(await hikeLine(page).boundingBox()).toEqual(path);
		await chart.press('Home');
		await chart.press('Enter');
		await chart.press('ArrowRight');
		expect(await figure.boundingBox()).toEqual(initial);
		expect(await hikeLine(page).boundingBox()).toEqual(path);
		await chart.press('Escape');
		await page.mouse.move(160, 280);
		await page.mouse.wheel(0, 3000);
		await expect(page.getByText(/^Units ·/)).toBeInViewport();
		await page.setViewportSize({ width: 820, height: 870 });
		await expect.poll(() => isAcross(chart, page.getByRole('main'))).toBe(true);
		await expect(chart).toBeFocused();
		await expect(chart).toBeInViewport({ ratio: 1 });
	});

	test('remembers a drag through navigation and clamps it temporarily for a tablet, until reload', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await openHike(page);
		const edge = page.getByRole('separator', { name: 'Panel width' });
		await expect(edge).toHaveAttribute('aria-valuenow', '360');
		await edge.press('End');
		await expect(edge).toHaveAttribute('aria-valuenow', '640');
		await edge.press('ArrowLeft');
		await expect(edge).toHaveAttribute('aria-valuenow', '624');
		await edge.press('Home');
		await edge.press('ArrowRight');
		const box = await edge.boundingBox();
		if (!box) throw new Error('Missing edge');
		const x = box.x + box.width / 2;
		await page.mouse.move(x, 200);
		await page.mouse.down();
		await page.mouse.move(x + 124, 200);
		await page.mouse.up();
		await expect(edge).toHaveAttribute('aria-valuenow', '500');
		const panel = page.getByRole('main');
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		await page.setViewportSize({ width: 820, height: 1180 });
		await expect(edge).toHaveAttribute('aria-valuenow', '410');
		await expect.poll(() => isAcross(chart, panel)).toBe(true);
		await page.setViewportSize({ width: 393, height: 852 });
		await expect(edge).toHaveCount(0);
		await expect(panel).toHaveAttribute('data-layout', 'bottomSheet');
		await page.setViewportSize({ width: 1280, height: 800 });
		await expect(edge).toHaveAttribute('aria-valuenow', '500');
		await page.getByRole('link', { name: 'Edit Route' }).click();
		await expect(page.getByRole('heading', { name: 'Edit Route' })).toBeVisible();
		await expect(edge).toHaveAttribute('aria-valuenow', '500');
		await page.reload();
		await expect(edge).toHaveAttribute('aria-valuenow', '360');
	});

	test('frames a laptop hike over the chart, zooms in both directions and resets both views', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1280, height: 800 });
		await openHike(page);
		const chart = page.getByRole('slider', { name: 'Position along the hike' });
		const figure = page.getByRole('figure').filter({ has: chart });
		await expect.poll(() => isAboveSheet(hikeLine(page), figure, 1280)).toBe(true);
		await expect
			.poll(() => isAboveSheet(page.getByRole('button', { name: 'Fit to Trail' }), figure, 1280))
			.toBe(true);
		const box = await chart.boundingBox();
		if (!box) throw new Error('Missing chart');
		expect(box.width).toBeGreaterThan(700);
		const original = await hikeWidth(page);
		const reset = page.getByRole('button', { name: 'Reset Zoom' });
		await chart.press('Home');
		await expect(chart).toHaveAttribute('aria-valuetext', /6% grade · Ground$/);
		await chart.press('Enter');
		await chart.press('ArrowRight');
		await chart.press('Escape');
		await expect(reset).toHaveCount(0);
		await chart.press('Home');
		await chart.press('Enter');
		await chart.press('ArrowRight');
		await chart.press('Enter');
		await expect(reset).toBeVisible();
		await expect.poll(() => hikeWidth(page)).toBeGreaterThan(original);
		await chart.press('End');
		await expect(chart).toHaveAttribute('aria-valuenow', '105');
		await reset.press('Enter');
		await expect(chart).toBeFocused();
		await expect.poll(() => hikeWidth(page)).toBeCloseTo(original);
		await page.mouse.move(box.x + box.width * 0.7, box.y + 50);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width * 0.5, box.y + 50);
		await page.mouse.up();
		await expect(reset).toBeVisible();
		await expect.poll(() => hikeWidth(page)).toBeGreaterThan(original);
		await chart.press('Home');
		await expect(chart).toHaveAttribute('aria-valuetext', /^2\.6\d+ kilometres · .* grade · /);
		await page.getByRole('button', { name: 'Fit to Trail' }).click();
		await expect(reset).toHaveCount(0);
		await expect.poll(() => hikeWidth(page)).toBeCloseTo(original);
	});

	test('keeps the previous results beside the trail and returns to the chosen row after resizing', async ({
		page
	}) => {
		await page.setViewportSize({ width: 1680, height: 960 });
		await page.goto('/trails');
		const rows = page.getByRole('listitem').getByRole('button');
		await rows.first().press('Enter');
		const list = page.getByRole('complementary', { name: 'Trail results' });
		await expect(list).toBeVisible();
		const results = list.getByRole('button');
		await expect(results.first()).toHaveAttribute('aria-current', 'page');
		const first = page.url();
		await results.nth(1).press('Enter');
		await expect(page).not.toHaveURL(first);
		await expect(results.nth(1)).toHaveAttribute('aria-current', 'page');
		const back = page.getByRole('button', { name: 'Trails', exact: true });
		await expect(back).toBeFocused();
		const selected = page.url();
		await results.nth(1).focus();
		await page.setViewportSize({ width: 820, height: 1180 });
		await expect(list).toHaveCount(0);
		await expect(page).toHaveURL(selected);
		await expect(back).toBeFocused();
		await page.setViewportSize({ width: 1680, height: 960 });
		await expect(results.nth(1)).toHaveAttribute('aria-current', 'page');
		await page.getByRole('button', { name: 'Edit Route' }).press('Enter');
		await expect(list).toHaveCount(0);
		await page.goBack();
		await expect(list).toBeVisible();
		await back.press('Enter');
		await expect(page).toHaveURL(/\/trails$/);
		await expect(rows.nth(1)).toBeFocused();
	});
});

test('returning to the list and immediately reopening a trail ignores a late Back event', async ({
	page
}) => {
	await page.setViewportSize({ width: 1680, height: 960 });
	await page.goto('/trails');
	const listAddress = page.url();
	const row = page.getByRole('main').getByRole('listitem').first().getByRole('button');
	await row.press('Enter');
	const back = page.getByRole('button', { name: 'Trails', exact: true });
	await back.waitFor();
	const trailAddress = page.url();
	await back.press('Enter');
	await expect(row).toBeFocused();
	await row.press('Enter');
	await expect(page).toHaveURL(trailAddress);
	// History traversal can queue the original hashchange behind the next activation.
	await page.evaluate(
		({ oldURL, newURL }) => {
			window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL, newURL }));
		},
		{ oldURL: trailAddress, newURL: listAddress }
	);
	await expect(page.getByRole('complementary', { name: 'Trail results' })).toBeVisible();
	await expect(back).toBeVisible();
});
