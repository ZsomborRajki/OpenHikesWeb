import { chartBandColors } from './support/chart.ts';
import { expect, openHike, test, WALK, WALK_WITHOUT_HEIGHTS } from './support/app.ts';
import {
	hikeLine,
	shadedCasing,
	shadedCasingContrast,
	shadedStretches,
	stretchColors,
	stretchShades
} from './support/map.ts';

/** The steps the Thumsee Loop is drawn in, start to finish. */
const WALK_SHADES = ['easiest', 'easy', 'easiest', 'easy', 'easiest', 'easy', 'easiest'];

test.describe('the colors of a hike’s line', () => {
	test('colors the walk by how steep it is, with a key to the colors', async ({ page }) => {
		await openHike(page, WALK);

		const colorBy = page.getByRole('radiogroup', { name: 'Color By' });
		await expect(colorBy.getByRole('radio', { name: 'Elevation' })).toBeChecked();
		await expect(shadedStretches(page)).toHaveCount(WALK_SHADES.length);
		expect(await stretchShades(page)).toEqual(WALK_SHADES);
		await expect(shadedCasing(page)).toHaveCount(1);
		const key = page.getByRole('img', { name: 'Steepness colors' });
		await expect(key).toBeVisible();
		await expect(key).toHaveAccessibleDescription(
			'From green for level ground to black for grades of 40 percent or more'
		);
		await expect(key).toHaveText('0% 10% 15% 20% 30% 40%');
		await expect(
			page.getByText('Colors the line by how steep it is, uphill or down.')
		).toBeVisible();
	});

	test('draws the elevation in the colors of the line on the map', async ({ page }) => {
		await openHike(page, WALK);
		await expect(shadedStretches(page)).toHaveCount(WALK_SHADES.length);

		const colors = await stretchColors(page);

		await expect.poll(() => chartBandColors(page)).toEqual(colors);
	});

	test('draws the line and its elevation in their own colors at None', async ({ page }) => {
		await openHike(page, WALK);

		await page.getByRole('radio', { name: 'None' }).click();

		await expect(page.getByRole('radio', { name: 'None' })).toBeChecked();
		await expect(shadedStretches(page)).toHaveCount(0);
		await expect(shadedCasing(page)).toHaveCount(0);
		await expect(hikeLine(page)).toHaveAttribute('style', /stroke: rgb\(27, 127, 59\)/);
		await expect.poll(() => chartBandColors(page)).toEqual([]);
		await expect(page.getByText('The line is drawn in its own color.')).toBeVisible();
		await expect(page.getByRole('img', { name: 'Steepness colors' })).toBeVisible();
	});

	test('edges the colored line apart from the sketch’s sheet, light or dark', async ({ page }) => {
		await openHike(page, WALK);
		await expect(shadedCasing(page)).toHaveCount(1);

		for (const colorScheme of ['light', 'dark'] as const) {
			await page.emulateMedia({ colorScheme });
			// WCAG's least for the parts of a graphic it is read by.
			await expect.poll(() => shadedCasingContrast(page)).toBeGreaterThanOrEqual(3);
		}
	});

	test('moves the choice with the arrow keys, as a radio group does', async ({ page }) => {
		await openHike(page, WALK);
		const elevation = page.getByRole('radio', { name: 'Elevation' });
		const none = page.getByRole('radio', { name: 'None' });

		await elevation.focus();
		await page.keyboard.press('ArrowRight');

		await expect(none).toBeChecked();
		await expect(none).toBeFocused();
		await expect(shadedStretches(page)).toHaveCount(0);

		await page.keyboard.press('ArrowLeft');

		await expect(elevation).toBeChecked();
		await expect(shadedStretches(page)).toHaveCount(WALK_SHADES.length);
	});

	test('offers nothing to color by for a hike with no heights', async ({ page }) => {
		await openHike(page, WALK_WITHOUT_HEIGHTS);

		await expect(page.getByRole('radiogroup', { name: 'Color By' })).toHaveCount(0);
		await expect(page.getByRole('img', { name: 'Steepness colors' })).toHaveCount(0);
		await expect(page.getByRole('slider', { name: 'Position along the hike' })).toHaveCount(0);
		await expect(hikeLine(page)).toHaveCount(1);
		await expect(shadedStretches(page)).toHaveCount(0);
	});
});
