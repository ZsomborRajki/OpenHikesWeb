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
import { mapSurface } from './support/map.ts';
import { failTrailSquares, holdTrailSquares } from './support/tiles.ts';

/** Three stops along the golden walk, as the maker's address holds them. */
const WALK_STOPS = '1..opsg7CojpxY4-Jn1e3-JnlS';
/** The two ends of a leg the router finds a second way for. */
const ACROSS_THE_HILL = '1..21oi7C6ou2YhqQo8nB';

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

	test('the trail maker, with nothing drawn', async ({ page }) => {
		await page.goto('/make');
		await expect(page.getByRole('heading', { name: 'New Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with a trail drawn and measured', async ({ page }) => {
		await page.goto(`/make#${WALK_STOPS}`);
		await expect(page.getByRole('definition')).toHaveText(['3.4 km', '216 m', '166 m']);

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, colored by difficulty', async ({ page }) => {
		await page.goto(`/make#${WALK_STOPS}`);
		await page.getByRole('radio', { name: 'Difficulty' }).click();
		await expect(
			page.getByText('Colors the line by its OpenStreetMap difficulty grade.')
		).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with another way on offer and the map in the keyboard’s hands', async ({
		page
	}) => {
		await page.goto(`/make#${ACROSS_THE_HILL}`);
		await expect(page.getByRole('button', { name: /^Take the [\d.]+ km Way/ })).toBeVisible();
		await mapSurface(page).focus();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with a leg whose trails cannot be read', async ({ page }) => {
		await failTrailSquares(page);
		await page.goto(`/make#${WALK_STOPS}`);
		await expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, asking for a trail’s name', async ({ page }) => {
		await page.goto(`/make#${WALK_STOPS}`);
		await page.getByRole('button', { name: 'Download GPX' }).click();
		await expect(page.getByRole('dialog', { name: 'Name Your Trail' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('the trail maker, with an address it cannot read', async ({ page }) => {
		await page.goto('/make#9.x.ABC');
		await expect(page.getByRole('alert')).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});

	test('an address with nothing behind it', async ({ page }) => {
		await page.goto('/plan');
		await expect(page.getByRole('heading', { name: 'Page Not Found' })).toBeVisible();

		expect(await violations(page)).toEqual([]);
	});
});
