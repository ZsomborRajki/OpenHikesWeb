import type { Locator } from '@playwright/test';
import { expect, openHike, test } from './support/app.ts';
import { hikeLine } from './support/map.ts';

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

		await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });

		const panel = page.getByRole('main');
		const colorBy = page.getByRole('radiogroup', { name: 'Color By' });
		for (const target of [
			...(await colorBy.getByRole('radio').all()),
			page.getByRole('img', { name: 'Steepness colors' }),
			page.getByRole('heading', { name: 'Trail', level: 2 })
		]) {
			await expect.poll(() => isAcross(target, panel)).toBe(true);
		}
	});
});
