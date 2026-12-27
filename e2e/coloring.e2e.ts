import { chartBandColors, plainChartCasing, plainChartColor } from './support/chart.ts';
import { expect, openHike, test, TRAIL, WALK, WALK_WITHOUT_HEIGHTS } from './support/app.ts';
import { failTrailSquares, holdTrailSquares } from './support/tiles.ts';
import {
	pin,
	casing,
	highlight,
	hikeLine,
	shadedCasing,
	shadedCasingContrast,
	shadedStretches,
	stretchColors,
	stretchShades
} from './support/map.ts';

/** The steps the Thumsee Loop is drawn in, start to finish. */
const WALK_SHADES = ['easiest', 'easy', 'easiest', 'easy', 'easiest', 'easy', 'easiest'];
/**
 * The steps its graded trails are drawn in: mountain hiking in yellow,
 * hiking in green. Between them no grade is mapped, and the line keeps its
 * own color.
 */
const WALK_GRADES = ['easy', 'easy', 'easiest', 'easy', 'easy', 'easy'];
/** The steps the graded trails up to the Kühroint hut are drawn in. */
const TRAIL_GRADES = ['easiest', 'easiest', 'easy', 'easy', 'easy'];
/** The trail's own color, which is not the site's: the line's and the chart's where no grade is. */
const TRAIL_COLOR = 'rgb(194, 65, 12)';

/** The Thumsee Loop in white, which the light panel would swallow. */
const WHITE_WALK = {
	...WALK,
	text: JSON.stringify({ ...(JSON.parse(WALK.text) as object), tint: '#FFFFFF' })
};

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
		// As in the app, the key says what either coloring would show: easier to harder.
		await expect(page.getByRole('img', { name: 'Difficulty colors' })).toHaveText('Easier Harder');
	});

	test('colors the walk by the difficulty grades of the trails under it', async ({ page }) => {
		await openHike(page, WALK);

		await page.getByRole('radio', { name: 'Difficulty' }).click();

		await expect(page.getByRole('radio', { name: 'Difficulty' })).toBeChecked();
		await expect(shadedStretches(page)).toHaveCount(WALK_GRADES.length);
		expect(await stretchShades(page)).toEqual(WALK_GRADES);
		await expect(shadedCasing(page)).toHaveCount(1);
		const key = page.getByRole('img', { name: 'Difficulty colors' });
		await expect(key).toHaveAccessibleDescription(
			'From green for hiking to black for difficult alpine hiking'
		);
		await expect(key).toHaveText('Easier Harder');
		await expect(
			page.getByText('Colors the line by its OpenStreetMap difficulty grade.')
		).toBeVisible();
	});

	test('draws the elevation in the grades’ colors, and the hike’s own between them', async ({
		page
	}) => {
		await openHike(page, TRAIL);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(shadedStretches(page)).toHaveCount(TRAIL_GRADES.length);
		expect(await stretchShades(page)).toEqual(TRAIL_GRADES);

		const colors = await stretchColors(page);

		// The trail's own color before, between and after its graded stretches, as on the map.
		const bands = [TRAIL_COLOR, ...colors.flatMap((color) => [color, TRAIL_COLOR])];
		await expect.poll(() => chartBandColors(page)).toEqual(bands);
	});

	test('draws the elevation in the hike’s own color while the grades are found, and at None', async ({
		page
	}) => {
		const release = await holdTrailSquares(page);
		await openHike(page, TRAIL);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(page.getByRole('status')).toHaveText('Finding the difficulty grades…');

		expect(await chartBandColors(page)).toEqual([]);
		expect(await plainChartColor(page)).toBe(TRAIL_COLOR);

		release();
		await expect(shadedStretches(page)).toHaveCount(TRAIL_GRADES.length);
		await page.getByRole('radio', { name: 'None' }).click();

		await expect.poll(() => chartBandColors(page)).toEqual([]);
		expect(await plainChartColor(page)).toBe(TRAIL_COLOR);
	});

	test('draws the line plain until the grades are found', async ({ page }) => {
		const release = await holdTrailSquares(page);
		await openHike(page, WALK);

		await page.getByRole('radio', { name: 'Difficulty' }).click();

		// A status, so a screen reader hears the grades arrive as well.
		await expect(page.getByRole('status')).toHaveText('Finding the difficulty grades…');
		await expect(shadedStretches(page)).toHaveCount(0);
		release();
		await expect(shadedStretches(page)).toHaveCount(WALK_GRADES.length);
		await expect(page.getByRole('status')).toHaveText(
			'Colors the line by its OpenStreetMap difficulty grade.'
		);
	});

	for (const coloring of ['Elevation', 'Difficulty']) {
		test(`keeps the place a scrub marks on the map when the trail arrives, colored by ${coloring}`, async ({
			page
		}) => {
			const release = await holdTrailSquares(page);
			await openHike(page, WALK);
			await page.getByRole('radio', { name: coloring }).click();
			const chart = page.getByRole('slider', { name: 'Position along the hike' });
			await chart.focus();
			await chart.press('ArrowRight');
			await expect(highlight(page)).toBeVisible();

			release();

			await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();
			await expect(chart).toBeFocused();
			await expect(highlight(page)).toBeVisible();
		});
	}

	test('draws the line plain, and says so, when the trail under it cannot be read', async ({
		page
	}) => {
		await failTrailSquares(page);
		await openHike(page, WALK);

		await page.getByRole('radio', { name: 'Difficulty' }).click();

		await expect(page.getByRole('status')).toHaveText(
			'No OpenStreetMap difficulty grades were found along this hike. Choose Elevation to color it by how steep it is.'
		);
		await expect(shadedStretches(page)).toHaveCount(0);
		await expect(shadedCasing(page)).toHaveCount(0);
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

	test('draws the elevation in a white hike’s color over a casing on the light panel alone', async ({
		page
	}) => {
		await openHike(page, WHITE_WALK);
		await page.getByRole('radio', { name: 'None' }).click();

		await expect(plainChartCasing(page)).toBeVisible();
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(plainChartCasing(page)).toBeHidden();
	});

	test('draws the elevation in the walk’s green with no casing where the panel shows it plainly', async ({
		page
	}) => {
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'None' }).click();

		await expect(plainChartCasing(page)).toBeHidden();
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(plainChartCasing(page)).toBeVisible();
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

	test('colors a hike with no heights by difficulty alone', async ({ page }) => {
		await openHike(page, WALK_WITHOUT_HEIGHTS);

		await expect(page.getByRole('radio', { name: 'Elevation' })).toBeChecked();
		await expect(page.getByRole('status')).toHaveText(
			'This hike has no heights, so its steepness can’t be shown. Choose Difficulty to color it by how hard its trails are.'
		);
		await expect(page.getByRole('slider', { name: 'Position along the hike' })).toHaveCount(0);
		await expect(hikeLine(page)).toHaveCount(1);
		await expect(shadedStretches(page)).toHaveCount(0);

		await page.getByRole('radio', { name: 'Difficulty' }).click();

		await expect(shadedStretches(page)).toHaveCount(WALK_GRADES.length);
	});

	test('offers nothing else to color by when a hike has no heights and no grades', async ({
		page
	}) => {
		await failTrailSquares(page);
		await openHike(page, WALK_WITHOUT_HEIGHTS);

		await page.getByRole('radio', { name: 'Difficulty' }).click();

		await expect(page.getByRole('status')).toHaveText(
			'No OpenStreetMap difficulty grades were found along this hike.'
		);
	});
});

test('follows the browser until a map appearance is chosen, resetting on reload', async ({
	page
}) => {
	await page.emulateMedia({ colorScheme: 'dark' });
	const darkWalk = {
		...WALK,
		text: JSON.stringify({ ...(JSON.parse(WALK.text) as object), tint: '#111122' })
	};
	await openHike(page, darkWalk);
	const marker = pin(page, 'Start and finish');
	const edge = casing(page);
	await expect(edge).toHaveCSS('stroke', 'rgb(255, 255, 255)');
	await expect(marker).toHaveCSS('background-color', 'rgb(68, 238, 110)');
	const colors = await stretchColors(page);
	await page.emulateMedia({ colorScheme: 'light' });
	await expect(edge).toHaveCSS('stroke', 'rgb(0, 0, 0)');
	expect(await stretchColors(page)).not.toEqual(colors);
	const modes = page.getByRole('button', { name: 'Map Modes' });
	await modes.press('Enter');
	const automatic = page.getByRole('switch', { name: 'Match device appearance' });
	await expect(automatic).toBeChecked();
	await automatic.press('Space');
	await expect(automatic).not.toBeChecked();
	const light = page.getByRole('radio', { name: 'OpenHikes', exact: true });
	const dark = page.getByRole('radio', { name: 'OpenHikes Dark', exact: true });
	await light.focus();
	await expect(light).toBeChecked();
	await expect(light).toBeFocused();
	await page.keyboard.press('ArrowRight');
	await expect(dark).toBeChecked();
	await expect(automatic).not.toBeChecked();
	await page.keyboard.press('Escape');
	await expect(modes).toBeFocused();
	await expect(marker).toHaveCSS('background-color', 'rgb(68, 238, 110)');
	expect(await stretchColors(page)).toEqual(colors);
	await expect.poll(() => chartBandColors(page)).toEqual(colors);
	await page.getByRole('radio', { name: 'None' }).click();
	await expect(hikeLine(page)).toHaveCSS('stroke', 'rgb(17, 17, 34)');
	await expect(edge).toHaveCSS('stroke', 'rgb(255, 255, 255)');
	await page.emulateMedia({ colorScheme: 'dark' });
	await modes.press('Enter');
	// Wait for the app to observe the new device appearance before choosing its opposite.
	await automatic.press('Space');
	await expect(automatic).toBeChecked();
	await expect(dark).toBeChecked();
	await dark.press('ArrowLeft');
	await expect(light).toBeChecked();
	await expect(automatic).not.toBeChecked();
	await page.keyboard.press('Escape');
	await expect(edge).toHaveCSS('stroke', 'rgb(0, 0, 0)');
	await expect(marker).toHaveCSS('background-color', 'rgb(27, 127, 59)');
	await expect(hikeLine(page)).toHaveCSS('stroke', 'rgb(17, 17, 34)');
	await page.reload();
	await expect(edge).toHaveCSS('stroke', 'rgb(255, 255, 255)');
	await modes.press('Enter');
	await expect(automatic).toBeChecked();
});
