import { walk } from '#lib/library/library.fixtures.ts';
import { savedHikes } from './support/saved-hikes.ts';
import { violations } from './support/accessibility.ts';
import { chooseFile, driveThenWalk } from './support/files.ts';
import { expect, openHike, test } from './support/app.ts';

test.describe('library accessibility', () => {
	test('a saved link offers its local copy', async ({ page }) => {
		await openHike(page);
		await page.getByRole('button', { name: 'Add to My Hikes' }).click();
		await expect(page.getByRole('link', { name: 'Open in My Hikes' })).toBeFocused();
		expect(await violations(page)).toEqual([]);
	});
	test('My Hikes with no saved hikes', async ({ page }) => {
		await page.goto('/hikes');
		await expect(page.getByRole('heading', { name: 'No Hikes Yet' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
		await chooseFile(page, { ...driveThenWalk(), text: '<gpx/>' }, 'Import GPX Files');
		await page.getByText('Skipped files and tracks').press('Enter');
		await expect(page.getByText(/drive-then-walk.gpx.*No track/)).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
	test('My Hikes list, selection and saved hike', async ({ page }) => {
		const hike = walk();
		await savedHikes(page, [hike]);
		await page.getByRole('checkbox').check();
		expect(await violations(page)).toEqual([]);
		await page.getByRole('link', { name: new RegExp(hike.title) }).click();
		await expect(page.getByRole('button', { name: 'Rename' })).toBeVisible();
		expect(await violations(page)).toEqual([]);
	});
});
