import { expect, openHike, test, WALK, WALK_WITHOUT_HEIGHTS } from './support/app.ts';
import { hikeLine, shadedStretches } from './support/map.ts';

test.describe('the colors of a hike’s line', () => {
	test('colors the walk by how steep it is, with a key to the colors', async ({ page }) => {
		await openHike(page, WALK);

		const colorBy = page.getByRole('radiogroup', { name: 'Color By' });
		await expect(colorBy.getByRole('radio', { name: 'Elevation' })).toBeChecked();
		await expect(shadedStretches(page)).toHaveCount(7);
		await expect(shadedStretches(page).first()).toHaveClass(/sketch-shade-easiest/);
		await expect(shadedStretches(page).nth(1)).toHaveClass(/sketch-shade-easy(\s|$)/);
		const key = page.getByRole('img', { name: 'Steepness colors' });
		await expect(key).toBeVisible();
		await expect(key).toHaveAccessibleDescription(
			'From green for level ground to black for grades of 40 percent or more'
		);
		await expect(key).toHaveText('0%10%15%20%30%40%');
		await expect(
			page.getByText('Colors the line by how steep it is, uphill or down.')
		).toBeVisible();
	});

	test('draws the line in its own color at None', async ({ page }) => {
		await openHike(page, WALK);

		await page.getByRole('radio', { name: 'None' }).click();

		await expect(page.getByRole('radio', { name: 'None' })).toBeChecked();
		await expect(shadedStretches(page)).toHaveCount(0);
		await expect(hikeLine(page)).toHaveAttribute('style', /stroke: rgb\(27, 127, 59\)/);
		await expect(page.getByText('The line is drawn in its own color.')).toBeVisible();
		await expect(page.getByRole('img', { name: 'Steepness colors' })).toBeVisible();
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
		await expect(shadedStretches(page)).toHaveCount(7);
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
