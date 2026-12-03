//
// Every screen, audited by axe. The audit finds what a rule can: missing
// names, bad roles, contrast. What it cannot judge, such as whether a name
// is the right one, the other suites assert by finding controls by role
// and name.
//

import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
	expect,
	openHike,
	serveHike,
	test,
	TRAIL,
	WALK,
	WALK_WITHOUT_HEIGHTS
} from './support/app.ts';
import { failTrailSquares, holdTrailSquares } from './support/tiles.ts';

async function violations(page: Page): Promise<string[]> {
	const { violations: found } = await new AxeBuilder({ page }).analyze();
	return found.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' ')}`);
}

test.describe('accessibility', () => {
	test('the front page', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('heading', { name: 'Shared Hikes' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk, with its trail', async ({ page }) => {
		await openHike(page, WALK);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk colored by difficulty', async ({ page }) => {
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(
			page.getByText('Colors the line by its OpenStreetMap difficulty grade.')
		).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk while its difficulty grades are found', async ({ page }) => {
		const release = await holdTrailSquares(page);
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(page.getByText('Finding the difficulty grades…')).toBeVisible();

		expect(await violations(page)).toEqual([]);
		release();
	});

	test('a shared walk whose trail cannot be read', async ({ page }) => {
		await failTrailSquares(page);
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(
			page.getByText('No OpenStreetMap difficulty grades were found along this hike.')
		).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk drawn in its own color', async ({ page }) => {
		await openHike(page, WALK);
		await page.getByRole('radio', { name: 'None' }).click();
		await expect(page.getByRole('radio', { name: 'None' })).toBeChecked();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared walk with no heights', async ({ page }) => {
		await openHike(page, WALK_WITHOUT_HEIGHTS);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a shared trail', async ({ page }) => {
		await openHike(page, TRAIL);
		await expect(page.getByRole('region', { name: 'Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('a hike on its way', async ({ page }) => {
		const answer = Promise.withResolvers<undefined>();
		await page.route(`**/api/hikes/${WALK.id}`, async (route) => {
			await answer.promise;
			await route.abort();
		});
		await page.goto(`/${WALK.id}`);
		await expect(page.getByRole('heading', { name: 'Opening Hike' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
		answer.resolve(undefined);
	});

	for (const [status, heading] of [
		[404, 'Hike Not Found'],
		[502, 'Hike Can’t Be Shown'],
		[503, 'Hike Not Loaded']
	] as const) {
		test(`a link answered with ${String(status)}`, async ({ page }) => {
			await serveHike(page, WALK.id, status, '{}');
			await page.goto(`/${WALK.id}`);
			await expect(page.getByRole('heading', { name: heading })).toBeVisible();

			expect(await violations(page)).toEqual([]);
		});
	}

	test('an address with nothing behind it', async ({ page }) => {
		await page.goto('/plan');
		await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});
});
